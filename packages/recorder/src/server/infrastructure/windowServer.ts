import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, resolve, sep } from "node:path";

import { getWSConnectionHandler } from "@trpc/server/adapters/ws";
import { WebSocketServer } from "ws";

import { RecorderStartError } from "../../session/domain";
import {
  windowChannelRouter,
  type Subscriptions,
  type WindowTarget,
} from "./windowChannelRouter";

export type { WindowTarget } from "./windowChannelRouter";

export type WindowServer = {
  /** The window's local address, such as `http://127.0.0.1:53124/`. */
  readonly url: string;
  /** Hands it the started recorder. A window that connects before waits. */
  attach(target: WindowTarget): void;
  /** Closes every window's channel, then the server. */
  close(): Promise<void>;
};

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** The path of the window's channel, beside its files. */
const CHANNEL_PATH = "/channel";

/** How long closing waits for a window's subscription to send what it
 * still owes: a window that does not read its socket is not waited for. */
const FLUSH_LIMIT_MS = 1_000;

/** Whether a request names the loopback address the server is on, so that
 * a page which points a name of its own at it reads nothing. */
function namesLoopback(request: IncomingMessage): boolean {
  // A request with no Host header reads as "undefined": no loopback name.
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(request.headers.host));
}

/** Whether a request names the loopback address, from no origin or the
 * window's own. */
function isLoopback(request: IncomingMessage): boolean {
  const { host, origin } = request.headers;
  if (!namesLoopback(request)) return false;
  return origin === undefined || origin === `http://${host}`;
}

/** Whether a request brings `token` in its URL's `token` parameter. A URL
 * that does not parse brings none: whatever a request says is untrusted,
 * and this never throws. */
function bringsToken(request: IncomingMessage, token: string): boolean {
  let given: string | null;
  try {
    given = new URL(
      // Stryker disable next-line StringLiteral: a server's request always has its URL; the fallback is never taken
      request.url ?? "/",
      "http://window"
    ).searchParams.get("token");
  } catch {
    return false;
  }
  if (given === null) return false;
  const [a, b] = [Buffer.from(given), Buffer.from(token)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The path a request names, decoded, or null when it does not parse.
 * Whatever a request says is untrusted: this never throws. */
function pathOf(url: string | undefined): string | null {
  try {
    const path = decodeURIComponent(
      new URL(
        // Stryker disable next-line StringLiteral: a server's request always has its URL; the fallback is never taken
        url ?? "/",
        "http://window"
      ).pathname
    );
    return path.includes("\0") ? null : path;
  } catch {
    return null;
  }
}

/** The file a path names inside `folder`, or null when it names none
 * there. */
function fileFor(folder: string, path: string): string | null {
  const file = resolve(folder, `.${path === "/" ? "/index.html" : path}`);
  return file.startsWith(folder + sep) ? file : null;
}

/**
 * Serves the recorder window on plain Node `http` and `ws`, at a free port
 * of the loopback address: the window's built files from `folder`, and its
 * tRPC channel over a WebSocket. With `token`, the channel also admits a
 * window of any origin that brings it: the window an Agent App shows in its
 * chat, whose origin is the Agent App's (ADR-0081). Only starting can fail:
 * a server that cannot listen is a start error.
 */
export async function serveWindow(
  folder: string,
  token?: string
): Promise<WindowServer> {
  const root = resolve(folder);
  let attach!: (target: WindowTarget) => void;
  const target = new Promise<WindowTarget>((resolve) => (attach = resolve));
  let close!: () => void;
  const subscriptions: Subscriptions = {
    closing: new Promise((resolve) => (close = resolve)),
    open: new Set(),
    reporters: new Set(),
  };

  const server = createServer((request, response) => {
    const send = (status: number, type: string, body: string | Buffer) => {
      response.statusCode = status;
      response.setHeader("content-type", type);
      response.end(body);
    };
    // Who asks comes first: nothing else of a request from elsewhere is read.
    if (!isLoopback(request))
      return send(403, "text/plain", "Not a loopback request.");
    const path = pathOf(request.url);
    if (path === null) return send(400, "text/plain", "Bad request.");
    const file = fileFor(root, path);
    if (
      // Stryker disable next-line ConditionalExpression: reading null fails too, and that is answered "Not found." the same way
      file === null
    )
      return send(404, "text/plain", "Not found.");
    readFile(file).then(
      (body) =>
        send(
          200,
          CONTENT_TYPES[extname(file)] ?? "application/octet-stream",
          body
        ),
      () => send(404, "text/plain", "Not found.")
    );
  });
  const sockets = new WebSocketServer({ noServer: true });
  const handleConnection = getWSConnectionHandler({
    wss: sockets,
    router: windowChannelRouter,
    // Called once for each connection: the object is that window.
    createContext: () => ({ target, subscriptions, window: {} }),
  });
  server.on("upgrade", (request, socket, head) => {
    // The socket is ours from here: a program that is gone before it is
    // answered must not bring the recorder down.
    socket.on(
      "error",
      // Stryker disable next-line ArrowFunction: a socket emits "error" as it is destroyed; destroying it again changes nothing
      () => socket.destroy()
    );
    const refuse = (status: string) =>
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    // Who asks comes first: nothing else of a request from elsewhere is read.
    const admitted =
      isLoopback(request) ||
      (token !== undefined &&
        namesLoopback(request) &&
        bringsToken(request, token));
    if (!admitted) return refuse("403 Forbidden");
    const path = pathOf(request.url);
    if (path === null) return refuse("400 Bad Request");
    if (path !== CHANNEL_PATH) return refuse("403 Forbidden");
    sockets.handleUpgrade(request, socket, head, (ws) =>
      handleConnection(ws, request)
    );
  });

  await new Promise<void>((listening, failed) => {
    server.once("error", (cause) =>
      failed(
        new RecorderStartError(
          "port-in-use",
          `The recorder window could not be served. ${cause.message}`
        )
      )
    );
    server.listen(0, "127.0.0.1", listening);
  });
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/`,
    attach,
    async close() {
      // Every window is told the last update first: how the recorder ended.
      close();
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        Promise.all(subscriptions.open),
        new Promise((resolve) => (timer = setTimeout(resolve, FLUSH_LIMIT_MS))),
      ]);
      // Stryker disable next-line CallExpression: the timer only ends a race that is over; left, it keeps the process up to a second longer
      clearTimeout(timer);
      await new Promise<void>((closed) => {
        // Closed, not cut: what was sent still arrives.
        for (const ws of sockets.clients) ws.close(1001, "The recorder ended.");
        server.close(() => closed());
        // Stryker disable next-line CallExpression: every request is answered at once, so close() finds only idle connections, which it closes itself; this cuts a download still under way
        server.closeAllConnections();
      });
    },
  };
}
