// What a command sends a Session's process over its local socket, and what
// comes back: one JSON line each way on a connection of its own, then the
// connection closes. Neither side limits how long an answer takes, since a
// request may start a Run, which has no time limit. A command that holds
// what it asked for keeps its connection open after the answer: the process
// then knows it let go, also when it ended without a word.
import {
  createConnection,
  createServer,
  type Server,
  type Socket,
} from "node:net";

import {
  unanswerable,
  unknownRequest,
  type SessionAnswer,
  type SessionRequest,
} from "../../session/domain";

/** The value a line holds, if it holds an object. */
function objectIn(line: string): object | undefined {
  try {
    const parsed: unknown = JSON.parse(line);
    return typeof parsed === "object" && parsed !== null ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Calls `onLine` with the first line `connection` receives, once. */
function firstLine(connection: Socket, onLine: (line: string) => void): void {
  let received = "";
  connection.setEncoding("utf8");
  const onData = (chunk: string) => {
    received += chunk;
    const end = received.indexOf("\n");
    if (end === -1) return;
    connection.off("data", onData);
    connection.pause();
    onLine(received.slice(0, end));
  };
  connection.on("data", onData);
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The line that carries `answering`'s answer, and whether it is `ok`:
 * why there is none when it cannot be made or written as JSON, so the
 * command is answered anyway (rule 1). */
async function answerLine(
  answering: Promise<SessionAnswer>
): Promise<{ readonly line: string; readonly ok: boolean }> {
  try {
    const answer = await answering;
    return { line: JSON.stringify(answer), ok: answer.ok };
  } catch (error) {
    return { line: JSON.stringify(unanswerable(messageOf(error))), ok: false };
  }
}

/** A socket a Session's process listens on. */
export interface Listening {
  /** Stops listening, closes every connection that is not waiting for an
   * answer, and resolves once those that are have theirs. */
  readonly close: () => Promise<void>;
}

/** Listens on `socket`, answering the one request of each connection with
 * `answer`, whose kind the Session checks. A request `onceLetGo` gives
 * another for is one its command holds: answered `ok`, its connection
 * stays open, and once it closes that other request is asked. */
export function listen(
  socket: string,
  answer: (request: SessionRequest) => Promise<SessionAnswer>,
  onceLetGo: (request: SessionRequest) => SessionRequest | undefined = () =>
    undefined
): Promise<Listening> {
  // The connections that have not sent their request yet, or hold what
  // theirs asked for.
  const idle = new Set<Socket>();
  let closing = false;
  const server: Server = createServer((connection) => {
    // A command that went away before its answer has nobody to tell.
    connection.on("error", () => {});
    if (closing) return void connection.destroy();
    idle.add(connection);
    connection.on("close", () => idle.delete(connection));
    firstLine(connection, (line) => {
      idle.delete(connection);
      const request = objectIn(line) as SessionRequest | undefined;
      const afterwards = request && onceLetGo(request);
      void answerLine(
        request ? answer(request) : Promise.resolve(unknownRequest)
      ).then(({ line, ok }) => {
        if (!afterwards || !ok)
          return connection.end(`${line}\n`, () => connection.destroy());
        const letGo = () => {
          idle.delete(connection);
          // Its answer has nobody to tell.
          void answer(afterwards).catch(() => {});
        };
        // A command that went away while it waited for its answer.
        if (connection.destroyed || closing) return letGo();
        idle.add(connection);
        connection.once("close", letGo);
        connection.write(`${line}\n`);
        // Read on, so that the command's end is seen.
        connection.resume();
      });
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(socket, () =>
      resolve({
        close: () =>
          new Promise((closed) => {
            closing = true;
            server.close(() => closed());
            for (const connection of idle) connection.destroy();
          }),
      })
    );
  });
}

/** Sends `request` to the process listening on `socket` and resolves with
 * its answer, and with the connection, still open, when `keep` is set. It
 * rejects with the connection's error, whose `code` tells a socket nobody
 * listens on yet. */
function ask(
  socket: string,
  request: SessionRequest,
  keep: boolean
): Promise<{ readonly answer: SessionAnswer; readonly connection: Socket }> {
  return new Promise((resolve, reject) => {
    const connection = createConnection(socket);
    connection.on("connect", () =>
      connection.write(`${JSON.stringify(request)}\n`)
    );
    firstLine(connection, (line) => {
      if (!keep) connection.destroy();
      const answer = objectIn(line);
      if (answer)
        return resolve({ answer: answer as SessionAnswer, connection });
      connection.destroy();
      reject(new Error("it answered with something that is no answer"));
    });
    connection.on("error", reject);
    // Once answered, settling again changes nothing.
    connection.on("close", () =>
      reject(new Error("it closed the connection without an answer"))
    );
  });
}

/** Sends `request` to the process listening on `socket` and resolves with
 * its answer. It rejects with the connection's error, whose `code` tells a
 * socket nobody listens on yet. */
export const send = (
  socket: string,
  request: SessionRequest
): Promise<SessionAnswer> =>
  ask(socket, request, false).then(({ answer }) => answer);

/** What a command holds of a Session's process. */
export interface Held {
  readonly answer: SessionAnswer;
  /** Lets go of it, which the process hears. */
  readonly letGo: () => void;
  /** Resolves once the connection closed: the command let go, or the
   * process did, as it does when its Session ends. */
  readonly lost: Promise<void>;
}

/** Sends `request`, which asks for something to hold, as {@link send}
 * does, and keeps its connection open after an `ok` answer. */
export async function hold(
  socket: string,
  request: SessionRequest
): Promise<Held> {
  const { answer, connection } = await ask(socket, request, true);
  const lost = new Promise<void>((resolve) =>
    connection.once("close", () => resolve())
  );
  if (answer.ok) connection.resume();
  else connection.destroy();
  return { answer, letGo: () => connection.destroy(), lost };
}
