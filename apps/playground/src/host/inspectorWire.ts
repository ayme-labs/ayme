// The frames a Session's process speaks with its Inspector window over a
// WebSocket (packages/session/src/process/infrastructure/inspectorWindow.ts),
// spoken here between this page and the Inspector's frame in it. Every frame
// is a JSON string, as on the socket, so only plain data crosses.
import type { InspectorPort } from "@ayme-dev/ayme/internal";

/** One window's end of the wire: `receive` takes what the window sends. */
export type WindowWire = {
  receive(frame: string): void;
  close(): void;
};

/** What the Inspector's frame finds on its parent window, under {@link WIRE_KEY}. */
export type InspectorWireHost = {
  connect(send: (frame: string) => void): WindowWire;
};

export const WIRE_KEY = "__aymePlaygroundInspectorWire";

/** The one Tab the window ever shows: this page. */
const TAB = 1;

type Request = { id: number | string; method: string; params?: unknown };

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Serves the Inspector contract of `port` to each window that connects, once
 * the Host started; a request answers with why it did not, when it did not.
 */
export function inspectorWireHost(
  port: Promise<InspectorPort>
): InspectorWireHost {
  return {
    connect(send) {
      const reply = (frame: unknown) => send(JSON.stringify(frame));
      let stopEvents: (() => void) | undefined;
      let closed = false;
      // A window hears the Tab it shows first.
      reply({ tab: TAB });
      const answer = async (
        contract: InspectorPort,
        { id, method, params }: Request
      ) => {
        if (method === "subscribe" || method === "unsubscribe") {
          stopEvents?.();
          stopEvents =
            method === "subscribe"
              ? contract.subscribe((event) => reply({ event }))
              : undefined;
          return reply({ id, result: null });
        }
        try {
          const result = await contract.request(method, params);
          reply({ id, result: result ?? null });
        } catch (error) {
          reply({ id, error: messageOf(error) });
        }
      };
      return {
        receive(frame) {
          const request = JSON.parse(frame) as Request;
          void port.then(
            (contract) => (closed ? undefined : answer(contract, request)),
            (error: unknown) =>
              reply({ id: request.id, error: messageOf(error) })
          );
        },
        close() {
          closed = true;
          stopEvents?.();
        },
      };
    },
  };
}
