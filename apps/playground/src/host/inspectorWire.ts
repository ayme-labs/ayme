// The frames a Session's process speaks with its Inspector window over a
// WebSocket (packages/session/src/process/infrastructure/inspectorWindow.ts),
// spoken here between this page and the Inspector's frame in it. Every frame
// is a JSON string, as on the socket, so only plain data crosses.
import type { InspectorPort } from "@ayme-dev/ayme/internal";

export type WindowWire = {
  receive(frame: string): void;
  close(): void;
};

/** The frame's end, which the wire opens once the Host started, or closes. */
export type WindowEnd = {
  open(): void;
  message(frame: string): void;
  close(): void;
};

export type InspectorWireHost = {
  /** `frame` is the frame's window, the same object across its reloads. */
  connect(frame: object, end: WindowEnd): WindowWire;
};

export const WIRE_KEY = "__aymePlaygroundInspectorWire";

/** The fixed transport id of the one Tab the window shows: this page. */
const TAB = 1;

type Request = { id: number | string; method: string; params?: unknown };

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Serves the Inspector contract of `port` to each frame that connects, once
 * the Host started. A Host that did not start closes each connection unopened,
 * as a Session that is gone refuses its window's socket.
 */
export function inspectorWireHost(
  port: Promise<InspectorPort>
): InspectorWireHost {
  // Its failure is each connection's to report, and the page's.
  port.catch(() => {});
  // A frame's connection, which its next one replaces: a reloaded frame may
  // not have closed the one before.
  const connections = new Map<object, WindowWire>();
  return {
    connect(frame, end) {
      connections.get(frame)?.close();
      const reply = (frame: unknown) => end.message(JSON.stringify(frame));
      let contract: InspectorPort | undefined;
      let stopEvents: (() => void) | undefined;
      let closed = false;
      const answer = async ({ id, method, params }: Request) => {
        if (method === "subscribe" || method === "unsubscribe") {
          stopEvents?.();
          stopEvents =
            method === "subscribe"
              ? contract!.subscribe((event) => !closed && reply({ event }))
              : undefined;
          return reply({ id, result: null });
        }
        try {
          const result = await contract!.request(method, params);
          if (!closed) reply({ id, result: result ?? null });
        } catch (error) {
          if (!closed) reply({ id, error: messageOf(error) });
        }
      };
      const wire: WindowWire = {
        receive: (frame) => void answer(JSON.parse(frame) as Request),
        close() {
          if (closed) return;
          closed = true;
          stopEvents?.();
          if (connections.get(frame) === wire) connections.delete(frame);
        },
      };
      connections.set(frame, wire);
      port.then(
        (started) => {
          if (closed) return;
          contract = started;
          end.open();
          // A window hears the Tab it shows first.
          reply({ tab: TAB });
        },
        () => {
          wire.close();
          end.close();
        }
      );
      return wire;
    },
  };
}
