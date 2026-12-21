import { initTRPC } from "@trpc/server";
import * as z from "zod/mini";

import type {
  CommandResult,
  EntryId,
  RecorderCommand,
  RecorderCommandType,
  RecorderUpdate,
} from "../../contract";

/** What the window's channel reaches of the recorder: its handle's commands
 * and its updates, as promises and callbacks. */
export type WindowTarget = {
  send(command: RecorderCommand): Promise<CommandResult>;
  /** Calls the listener at once with the full state, then with every
   * change. Returns "unsubscribe". */
  subscribe(listener: (update: RecorderUpdate) => void): () => void;
};

const COMMAND_TYPES = [
  "record",
  "finish",
  "stop",
  "continue",
  "clear",
  "assertVisibility",
  "leaveAssertVisibility",
  "clearHighlight",
] as const satisfies readonly RecorderCommandType[];
/** An entry's id, as a window or the toolbar sends back one the engine
 * told it: it is taken as one here, where it arrives. */
const EntryIdSchema = z.pipe(
  z.string(),
  z.transform((id) => id as EntryId)
);
/** A command, as the window and the toolbar send it. One that names an
 * entry is told by its type: the others carry no more. */
export const CommandSchema = z.union([
  z.object({ type: z.enum(COMMAND_TYPES) }),
  z.object({ type: z.literal("discard"), entry: EntryIdSchema }),
  z.object({ type: z.literal("restore"), entry: EntryIdSchema }),
  z.object({
    type: z.literal("highlight"),
    entry: EntryIdSchema,
    // The row of the entry's changes whose element it is, counted from 0.
    row: z.optional(z.number()),
  }),
]);

/** A window, by its connection. */
export type WindowConnection = object;

/** The windows' subscriptions, which the server waits for when it closes. */
export type Subscriptions = {
  /** Resolves when the server closes: a subscription then sends the update
   * it still owes, and ends. */
  readonly closing: Promise<void>;
  /** Each open subscription, until it has ended. */
  readonly open: Set<Promise<void>>;
  /** Each window that asked to report the end, while it is subscribed. */
  readonly reporters: Set<WindowConnection>;
  /** The window that sent Finish last. */
  finishedBy?: WindowConnection;
  /** The window that reports the end, once the end is told. */
  reporter?: WindowConnection;
};

const t = initTRPC
  .context<{
    /** The recorder, once it has started: a window may connect before. */
    readonly target: Promise<WindowTarget>;
    readonly subscriptions: Subscriptions;
    readonly window: WindowConnection;
  }>()
  .create();

/**
 * Whether `window` reports the end, now that it is told: one window does,
 * among those that asked to. The one that sent Finish, since the developer
 * looks at it and an Agent App may ask them there whether to send its
 * message; otherwise the first that is told.
 */
function reportsEnd(windows: Subscriptions, window: WindowConnection) {
  if (!windows.reporters.has(window)) return false;
  windows.reporter ??=
    windows.finishedBy && windows.reporters.has(windows.finishedBy)
      ? windows.finishedBy
      : window;
  return windows.reporter === window;
}

/**
 * The window's channel, as the contract names it: the mutation `send` takes
 * a command and answers it, and the subscription `updates` gives the full
 * state first and then every change. Only the newest update waiting to be
 * sent is sent: each is the full state. A window that subscribes with
 * `reportsEnd` asks to report the end: the update that tells it says so to
 * one of them (`reportsEnd` in the contract).
 */
export const windowChannelRouter = t.router({
  send: t.procedure.input(CommandSchema).mutation(async ({ ctx, input }) => {
    if (input.type === "finish") ctx.subscriptions.finishedBy = ctx.window;
    return (await ctx.target).send(input);
  }),
  updates: t.procedure
    .input(z.optional(z.object({ reportsEnd: z.optional(z.boolean()) })))
    .subscription(async function* ({ ctx, input, signal }) {
      const { open, closing, reporters } = ctx.subscriptions;
      if (input?.reportsEnd) reporters.add(ctx.window);
      let ended!: () => void;
      const subscription = new Promise<void>((resolve) => (ended = resolve));
      open.add(subscription);
      let newest: RecorderUpdate | undefined;
      let closed = false;
      let wake: (() => void) | undefined;
      void closing.then(() => {
        closed = true;
        wake?.();
      });
      // tRPC gives a subscription a signal; one that never aborts stands in
      // where it does not.
      const leaving = signal ?? new AbortController().signal;
      leaving.addEventListener("abort", () => wake?.());
      const target = await ctx.target;
      const unsubscribe = target.subscribe((update) => {
        newest = update;
        wake?.();
      });
      try {
        while (!leaving.aborted) {
          if (newest) {
            const update = newest;
            newest = undefined;
            yield update.state.phase === "ended" &&
            reportsEnd(ctx.subscriptions, ctx.window)
              ? { ...update, reportsEnd: true as const }
              : update;
            continue;
          }
          // The last update is sent: there is nothing more to tell.
          if (closed) return;
          await new Promise<void>((resolve) => (wake = resolve));
          wake = undefined;
        }
      } finally {
        unsubscribe();
        reporters.delete(ctx.window);
        // Stryker disable next-line CallExpression: an ended subscription left in the set does not hold up closing; deleting it keeps the set small
        open.delete(subscription);
        ended();
      }
    }),
});
