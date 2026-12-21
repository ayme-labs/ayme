import { createConnection, createServer, type Socket } from "node:net";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";

import type { SessionAnswer } from "../../session/domain";
import { hold, listen, send } from "./wire";

/** A socket path in a folder of the test's own. */
function socketPath(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "ayme-wire-")));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, "s.sock");
}

/** A process on `socket` that does `onConnection` with each connection. */
async function peer(socket: string, onConnection: (c: Socket) => void) {
  const server = createServer(onConnection);
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  onTestFinished(
    () => new Promise<void>((resolve) => server.close(() => resolve()))
  );
  return server;
}

const answered: SessionAnswer = { ok: true, text: "Done." };

it("a command reads its answer at the end of its line, though the other side keeps the connection open", async () => {
  const socket = socketPath();
  const open: Socket[] = [];
  await peer(socket, (connection) => {
    open.push(connection);
    connection.once("data", () =>
      connection.write(`${JSON.stringify(answered)}\n`)
    );
  });
  onTestFinished(() => open.forEach((connection) => connection.destroy()));

  expect(await send(socket, { stop: {} })).toEqual(answered);
});

it("a command whose connection closes without an answer is told so", async () => {
  const socket = socketPath();
  await peer(socket, (connection) =>
    connection.once("data", () => connection.destroy())
  );

  await expect(send(socket, { stop: {} })).rejects.toThrow(
    "it closed the connection without an answer"
  );
});

it("a connection carries one request, however its bytes arrive", async () => {
  const socket = socketPath();
  let answerNow = () => {};
  const answer = vi.fn(
    () =>
      new Promise<SessionAnswer>(
        (resolve) => (answerNow = () => resolve(answered))
      )
  );
  const listening = await listen(socket, answer);
  onTestFinished(() => listening.close());

  const connection = createConnection(socket);
  connection.on("error", () => {});
  connection.resume();
  await new Promise((resolve) => connection.once("connect", resolve));
  connection.write('{"stop":');
  // Apart, so that the line arrives in pieces.
  await new Promise((resolve) => setTimeout(resolve, 20));
  connection.write("{}}\n");
  await new Promise((resolve) => setTimeout(resolve, 20));
  connection.write('{"stop":{}}\n');
  await new Promise((resolve) => setTimeout(resolve, 20));
  answerNow();
  await new Promise((resolve) => connection.once("close", resolve));

  expect(answer).toHaveBeenCalledTimes(1);
  expect(answer).toHaveBeenCalledWith({ stop: {} });
});

it("a connection's request is its first line, also when more arrives with it", async () => {
  const socket = socketPath();
  const answer = vi.fn(() => Promise.resolve(answered));
  const listening = await listen(socket, answer);
  onTestFinished(() => listening.close());

  const connection = createConnection(socket);
  connection.on("error", () => {});
  let told = "";
  connection.on("data", (data) => (told += String(data)));
  await new Promise((resolve) => connection.once("connect", resolve));
  connection.write('{"stop":{}}\n{"tools":{}}\n');
  await new Promise((resolve) => connection.once("close", resolve));

  expect(answer.mock.calls).toEqual([[{ stop: {} }]]);
  expect(told).toBe(`${JSON.stringify(answered)}\n`);
});

it("closing the socket closes the connections that never sent a request", async () => {
  const socket = socketPath();
  const listening = await listen(socket, () => Promise.resolve(answered));
  const idle = createConnection(socket);
  await new Promise((resolve) => idle.once("connect", resolve));
  const closed = new Promise((resolve) => idle.once("close", resolve));

  await listening.close();

  await closed;
});

/** A request whose command holds what it asked for, and what is asked once
 * it let go. */
const holding = (request: object) =>
  "record" in request ? ({ recorded: { by: "one" } } as const) : undefined;

it("a command that holds what it asked for keeps its connection, and the process hears when it lets go", async () => {
  const socket = socketPath();
  const answer = vi.fn(() => Promise.resolve(answered));
  const listening = await listen(socket, answer, holding);
  onTestFinished(() => listening.close());

  const held = await hold(socket, { record: { by: "one" } });

  expect(held.answer).toEqual(answered);
  expect(answer.mock.calls).toEqual([[{ record: { by: "one" } }]]);
  held.letGo();
  await held.lost;
  await vi.waitFor(() =>
    expect(answer.mock.calls).toEqual([
      [{ record: { by: "one" } }],
      [{ recorded: { by: "one" } }],
    ])
  );
});

it("a command refused what it asked to hold holds nothing: its connection closes with the answer", async () => {
  const socket = socketPath();
  const refused: SessionAnswer = { ok: false, text: "No." };
  const answer = vi.fn(() => Promise.resolve(refused));
  const listening = await listen(socket, answer, holding);
  onTestFinished(() => listening.close());

  const held = await hold(socket, { record: { by: "one" } });

  expect(held.answer).toEqual(refused);
  await held.lost;
  expect(answer).toHaveBeenCalledTimes(1);
});

it("a command that went away before its answer holds nothing either: the process hears it let go", async () => {
  const socket = socketPath();
  let answerNow = () => {};
  const answer = vi.fn((request: object) =>
    "record" in request
      ? new Promise<SessionAnswer>(
          (resolve) => (answerNow = () => resolve(answered))
        )
      : Promise.resolve(answered)
  );
  const listening = await listen(socket, answer, holding);
  onTestFinished(() => listening.close());
  const connection = createConnection(socket);
  connection.on("error", () => {});
  await new Promise((resolve) => connection.once("connect", resolve));
  connection.write('{"record":{"by":"one"}}\n');
  await vi.waitFor(() => expect(answer).toHaveBeenCalledTimes(1));

  connection.destroy();
  answerNow();

  await vi.waitFor(() =>
    expect(answer.mock.calls[1]).toEqual([{ recorded: { by: "one" } }])
  );
});

it("closing the socket closes the connections that hold something, which their commands hear", async () => {
  const socket = socketPath();
  const listening = await listen(
    socket,
    () => Promise.resolve(answered),
    holding
  );
  const held = await hold(socket, { record: { by: "one" } });

  await listening.close();

  await held.lost;
});
