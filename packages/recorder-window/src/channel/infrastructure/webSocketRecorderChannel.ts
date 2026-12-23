import { createTRPCUntypedClient, createWSClient, wsLink } from "@trpc/client";
import type {
  CommandResult,
  RecorderUpdate,
  ThemePreference,
} from "@ayme-dev/recorder/contract";

import type { WindowChannel } from "../application/recorderChannel";

/**
 * The channel to the recorder that serves this window, over tRPC on a
 * WebSocket at `url`. The window knows the engine only through its
 * contract: the mutations `send` and `showTheme` and the subscription
 * `updates`. A socket
 * that drops is opened again, and the subscription with it, which gives the
 * full state again. A theme lost with the socket is sent again.
 */
export function openRecorderChannel(url: string): WindowChannel {
  // Only one the recorder may not have heard is sent again: another window
  // may have chosen since.
  let lostTheme: ThemePreference | undefined;
  const showTheme = (theme: ThemePreference) => {
    lostTheme = undefined;
    // Nothing is shown of it when it fails: the window has its theme.
    client.mutation("showTheme", theme).catch(() => {
      lostTheme = theme;
    });
  };
  const socket = createWSClient({
    url,
    // The server is on loopback: trying again soon costs nothing.
    retryDelayMs: () => 500,
    onOpen: () => {
      if (lostTheme) showTheme(lostTheme);
    },
  });
  const client = createTRPCUntypedClient({
    links: [wsLink({ client: socket })],
  });
  return {
    send: (command) =>
      client.mutation("send", command) as Promise<CommandResult>,
    showTheme,
    subscribe(listener) {
      const subscription = client.subscription("updates", undefined, {
        onData: (update) => listener(update as RecorderUpdate),
      });
      return () => subscription.unsubscribe();
    },
  };
}
