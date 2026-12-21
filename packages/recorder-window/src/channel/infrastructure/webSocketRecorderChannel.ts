import { createTRPCUntypedClient, createWSClient, wsLink } from "@trpc/client";
import type {
  CommandResult,
  RecorderUpdate,
} from "@ayme-dev/recorder/contract";

import type { RecorderChannel } from "../application/recorderChannel";

/** How many tries in a row to open the socket fail before a channel with
 * `onLost` gives up. */
const LOST_AFTER = 3;

/**
 * The channel to the recorder that serves this window, over tRPC on a
 * WebSocket at `url`. The window knows the engine only through its
 * contract: the mutation `send` and the subscription `updates`. A socket
 * that drops is opened again, and the subscription with it, which gives the
 * full state again. With `onLost`, it gives up once {@link LOST_AFTER}
 * tries in a row failed, and calls it: a window in an Agent App's chat
 * reaches a recorder that ended with the `ayme mcp` that served it, and a
 * later one is at another address. With `reportsEnd`, it asks to report the
 * end, which the recorder has one such window do (`reportsEnd` in the
 * contract). `close` closes it for good.
 */
export function openRecorderChannel(
  url: string,
  {
    onLost,
    reportsEnd,
  }: { readonly onLost?: () => void; readonly reportsEnd?: true } = {}
): RecorderChannel & { readonly close: () => void } {
  let lost = false;
  const socket = createWSClient({
    url,
    // The server is on loopback: trying again soon costs nothing.
    retryDelayMs: (failed) => {
      if (onLost && failed >= LOST_AFTER && !lost) {
        lost = true;
        void socket.close();
        onLost();
      }
      return 500;
    },
  });
  const client = createTRPCUntypedClient({
    links: [wsLink({ client: socket })],
  });
  return {
    send: (command) =>
      client.mutation("send", command) as Promise<CommandResult>,
    subscribe(listener) {
      const subscription = client.subscription(
        "updates",
        reportsEnd && { reportsEnd },
        {
          onData: (update) => listener(update as RecorderUpdate),
        }
      );
      return () => subscription.unsubscribe();
    },
    close: () => void socket.close(),
  };
}
