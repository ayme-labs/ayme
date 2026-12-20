import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, onTestFinished } from "vitest";

import { readTabOrder } from "./tabList";

describe("a read of the tab list", () => {
  /** A server on a free port that answers each request with `answer`, and
   * the address of its tab list. */
  async function serving(
    answer: (request: IncomingMessage, response: ServerResponse) => void
  ) {
    const server = createServer(answer);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    onTestFinished(
      () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        })
    );
    const { port } = server.address() as AddressInfo;
    return `http://127.0.0.1:${port}/json/list`;
  }
  const reading = { signal: new AbortController().signal, deadline: 5000 };

  /** The message of the error `read` fails with. */
  const refusal = (read: Promise<unknown>) =>
    read.then(
      () => {
        throw new Error("The read did not fail.");
      },
      (error: unknown) => (error as Error).message
    );

  it("gives the ids of the tabs the list answers", async () => {
    const list = await serving((_, response) =>
      response.end(
        JSON.stringify([{ id: "A", type: "page", url: "about:blank" }])
      )
    );

    expect(await readTabOrder(list, reading)).toEqual(["A"]);
  });

  it("refuses an answer with a failing HTTP status", async () => {
    const list = await serving((_, response) => {
      response.statusCode = 502;
      response.end("[]");
    });

    expect(await refusal(readTabOrder(list, reading))).toBe(
      `${list} answered with HTTP status 502.`
    );
  });

  it.each([
    ["no list", { id: "A", type: "page" }],
    ["an entry that is no target", ["A"]],
    ["a page without an id", [{ type: "page", url: "about:blank" }]],
  ])("refuses an answer that gives %s", async (_, body) => {
    const list = await serving((_, response) =>
      response.end(JSON.stringify(body))
    );

    expect(await refusal(readTabOrder(list, reading))).toBe(
      `${list} answered something other than the browser's tab list: ${_}.`
    );
  });

  it("refuses to follow a redirect, so the read never leaves the address it was given", async () => {
    let followed = false;
    const elsewhere = await serving((_, response) => {
      followed = true;
      response.end("[]");
    });
    const list = await serving((_, response) => {
      response.writeHead(302, { location: elsewhere });
      response.end();
    });

    expect(await refusal(readTabOrder(list, reading))).toBe(
      `${list} redirected to ${elsewhere}. ayme reads the tab list only at the address the browser was joined at.`
    );
    expect(followed).toBe(false);
  });

  it("gives up on a list whose body never ends, at its deadline", async () => {
    const list = await serving((_, response) => response.write("[{"));

    expect(
      await refusal(readTabOrder(list, { ...reading, deadline: 100 }))
    ).toBe(`${list} did not answer within 0.1 seconds.`);
  });

  it("stops when the Session ends", async () => {
    const list = await serving((_, response) => response.write("[{"));
    const ending = new AbortController();

    const read = readTabOrder(list, { signal: ending.signal, deadline: 5000 });
    ending.abort();

    await expect(read).rejects.toThrow();
  });
});
