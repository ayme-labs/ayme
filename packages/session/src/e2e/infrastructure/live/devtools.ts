// ayme's own connection to Chromium's DevTools protocol, beside e2e's: e2e
// hands out no DevTools session, no binding and no way to evaluate on an
// element, and the runtime needs all three.
import { WebSocket } from "ws";

export type Params = Record<string, unknown>;
type Listener = (params: never) => void;

type Message = {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Params;
  readonly result?: unknown;
  readonly error?: { readonly message: string };
  readonly sessionId?: string;
};

/** One DevTools session, in the shape of Playwright's `CDPSession`, so the
 * Session's code for Playwright takes it as it is. */
export type DevToolsSession = {
  readonly id: string | undefined;
  send<T = never>(method: string, params?: Params): Promise<T>;
  on(event: string, listener: Listener): void;
  off(event: string, listener: Listener): void;
  once(event: string, listener: Listener): void;
  detach(): Promise<void>;
};

export type DevTools = {
  /** The browser's own session. */
  readonly root: DevToolsSession;
  attach(targetId: string): Promise<DevToolsSession>;
  isOpen(): boolean;
  /** Settles once the connection is gone, however it went. */
  readonly closed: Promise<void>;
  close(): void;
};

export async function connectDevTools(socket: string): Promise<DevTools> {
  // Chromium sends a page's whole state in one message.
  const connection = new WebSocket(socket, { maxPayload: 0 });
  await new Promise<void>((resolve, reject) => {
    connection.once("open", () => resolve());
    connection.once("error", reject);
  });
  let lastId = 0;
  const waiting = new Map<
    number,
    {
      session: string | undefined;
      resolve(value: unknown): void;
      reject(error: Error): void;
    }
  >();
  const sessions = new Map<
    string | undefined,
    { tell(event: string, params: Params): void; end(): void }
  >();

  const open = (id: string | undefined): DevToolsSession => {
    const listeners = new Map<string, Set<Listener>>();
    const on = (event: string, listener: Listener) => {
      const heard = listeners.get(event) ?? new Set();
      listeners.set(event, heard.add(listener));
    };
    const off = (event: string, listener: Listener) =>
      void listeners.get(event)?.delete(listener);
    const tell = (event: string, params: Params) => {
      for (const listener of [...(listeners.get(event) ?? [])])
        listener(params as never);
    };
    const end = () => {
      sessions.delete(id);
      for (const [call, { session, reject }] of waiting)
        if (session === id) {
          waiting.delete(call);
          reject(new Error("Target page, context or browser has been closed"));
        }
      tell("close", {});
    };
    sessions.set(id, { tell, end });
    return {
      id,
      on,
      off,
      once(event, listener) {
        const once = (params: never) => {
          off(event, once);
          listener(params);
        };
        on(event, once);
      },
      send: <T>(method: string, params: Params = {}) =>
        new Promise<T>((resolve, reject) => {
          if (!sessions.has(id))
            return reject(new Error("The DevTools session has ended."));
          const call = ++lastId;
          waiting.set(call, {
            session: id,
            resolve: resolve as (value: unknown) => void,
            reject,
          });
          connection.send(
            JSON.stringify({
              id: call,
              method,
              params,
              ...(id === undefined ? {} : { sessionId: id }),
            })
          );
        }),
      async detach() {
        if (id === undefined || !sessions.has(id)) return;
        await root.send("Target.detachFromTarget", { sessionId: id });
      },
    };
  };

  const root = open(undefined);
  root.on("Target.detachedFromTarget", ({ sessionId }: { sessionId: string }) =>
    sessions.get(sessionId)?.end()
  );
  connection.on("message", (data: Buffer) => {
    const message = JSON.parse(data.toString("utf8")) as Message;
    if (message.id === undefined)
      return sessions
        .get(message.sessionId)
        ?.tell(message.method!, message.params ?? {});
    const call = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) call?.reject(new Error(message.error.message));
    else call?.resolve(message.result);
  });
  const closed = new Promise<void>((resolve) =>
    connection.once("close", () => {
      for (const { end } of [...sessions.values()]) end();
      resolve();
    })
  );
  connection.on("error", () => {});

  return {
    root,
    async attach(targetId) {
      const { sessionId } = await root.send<{ sessionId: string }>(
        "Target.attachToTarget",
        { targetId, flatten: true }
      );
      return open(sessionId);
    },
    isOpen: () => connection.readyState === WebSocket.OPEN,
    closed,
    close: () => connection.close(),
  };
}
