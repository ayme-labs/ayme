import type {
  CommandResult,
  RecorderUpdate,
  ThemePreference,
  ToolbarMessage,
} from "@ayme-dev/recorder/contract";

import type { ToolbarChannel } from "../application/recorderChannel";
import { newest } from "../domain/newest";

/** Asks again once each answer comes, and passes it on, until it is
 * unsubscribed or the answer is null. */
function pull<T>(ask: () => Promise<unknown>, hear: (heard: T) => void) {
  let subscribed = true;
  void (async () => {
    while (subscribed) {
      const heard = (await ask().catch(() => null)) as T | null;
      // The recorder has ended, or the page is going away.
      if (!heard || !subscribed) return;
      hear(heard);
    }
  })();
  return () => {
    subscribed = false;
  };
}

/**
 * The in-page toolbar's channel to the recorder, through the one function
 * the engine puts in every recorded page (`call`). The toolbar pulls the
 * state: it asks for the first update above the newest it heard, and asks
 * again once that comes, until the recorder has ended. An update older than
 * one it heard is not passed on. It pulls the window's theme the same way.
 */
export function openPageRecorderChannel(
  call: (message: ToolbarMessage) => Promise<unknown>
): ToolbarChannel {
  return {
    send: (command) =>
      call({ kind: "send", command }) as Promise<CommandResult>,
    subscribe(listener) {
      let shown: RecorderUpdate | null = null;
      return pull<RecorderUpdate>(
        () => call({ kind: "update", after: shown?.revision ?? -1 }),
        (heard) => {
          const next = newest(shown, heard);
          if (next === shown) return;
          shown = next;
          listener(next);
        }
      );
    },
    subscribeToTheme(listener) {
      let shown: ThemePreference = "system";
      return pull<ThemePreference>(
        () => call({ kind: "theme", after: shown }),
        (heard) => {
          shown = heard;
          listener(heard);
        }
      );
    },
  };
}
