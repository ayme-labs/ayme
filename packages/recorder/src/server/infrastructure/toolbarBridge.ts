import * as z from "zod/mini";

import type {
  CommandResult,
  RecorderUpdate,
  ThemePreference,
  ToolbarMessage,
} from "../../contract";
import {
  CommandSchema,
  ThemeSchema,
  type RecorderTarget,
} from "./windowChannelRouter";

/**
 * The in-page toolbar's way to the recorder. Every recorded page gets one
 * function, which the toolbar calls with a `ToolbarMessage`: the browser's
 * adapter exposes `answer` as that function, and knows nothing else of the
 * toolbar. It reaches the recorder only through the handle every caller
 * gets, attached by the composition root, as the window's channel does.
 */
export type ToolbarBridge = {
  /** Answers one message from a page. Anything that is not a toolbar's
   * message is answered "ignored". */
  answer(
    message: unknown
  ): Promise<CommandResult | RecorderUpdate | ThemePreference | null>;
  /** Hands it the started recorder. A toolbar that asks before waits. */
  attach(target: RecorderTarget): void;
  /** Shows this theme in every toolbar, now and in the pages still to
   * come. */
  showTheme(theme: ThemePreference): void;
  /** The recorder has ended: a toolbar that waits is told its last update,
   * and is answered null from then on. */
  close(): void;
};

const MessageSchema = z.union([
  z.object({ kind: z.literal("send"), command: CommandSchema }),
  z.object({ kind: z.literal("update"), after: z.number() }),
  z.object({ kind: z.literal("theme"), after: ThemeSchema }),
]);

/** The toolbar's way to the recorder: state is pulled, one update at a
 * time, so no call into the page is needed to tell it a change. */
export function toolbarBridge(): ToolbarBridge {
  let attach!: (target: RecorderTarget) => void;
  const target = new Promise<RecorderTarget>((resolve) => (attach = resolve));
  let newest: RecorderUpdate | undefined;
  let theme: ThemePreference = "system";
  let closed = false;
  /** Toolbars waiting for something newer than they show. */
  const waiting = new Set<() => void>();
  const wakeAll = () => {
    for (const wake of [...waiting]) wake();
  };
  void target.then(({ subscribe }) =>
    subscribe((update) => {
      newest = update;
      wakeAll();
    })
  );

  /** What `read` has to tell, as soon as it has something; null once the
   * recorder has ended and it has not. */
  const pull = async <T>(read: () => T | undefined): Promise<T | null> => {
    for (;;) {
      const told = read();
      if (told !== undefined) return told;
      if (closed) return null;
      await new Promise<void>((resolve) => {
        const wake = () => {
          // Stryker disable next-line CallExpression: waking twice settles a promise that is settled; deleting it keeps the set small
          waiting.delete(wake);
          resolve();
        };
        waiting.add(wake);
      });
    }
  };

  return {
    async answer(message) {
      const parsed = MessageSchema.safeParse(message);
      if (!parsed.success) return "ignored";
      const known: ToolbarMessage = parsed.data;
      switch (known.kind) {
        case "send":
          return (await target).send(known.command);
        case "update":
          await target;
          return pull(() =>
            newest && newest.revision > known.after ? newest : undefined
          );
        case "theme":
          return pull(() => (theme === known.after ? undefined : theme));
      }
    },
    attach,
    showTheme(next) {
      theme = next;
      wakeAll();
    },
    close() {
      closed = true;
      wakeAll();
    },
  };
}
