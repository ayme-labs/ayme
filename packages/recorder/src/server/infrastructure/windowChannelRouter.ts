import { initTRPC } from "@trpc/server";
import * as z from "zod/mini";

import type {
  CommandResult,
  EntryId,
  RecorderCommand,
  RecorderCommandType,
  RecorderUpdate,
  ThemePreference,
} from "../../contract";

/** What the window's channel and the toolbar's bridge reach of the recorder:
 * its handle's commands and its updates, as promises and callbacks. */
export type RecorderTarget = {
  send(command: RecorderCommand): Promise<CommandResult>;
  /** Calls the listener at once with the full state, then with every
   * change. Returns "unsubscribe". */
  subscribe(listener: (update: RecorderUpdate) => void): () => void;
};

/** What the window's channel reaches: the recorder, and the toolbar for the
 * theme it shows. */
export type WindowTarget = RecorderTarget & {
  /** The window is on this theme now. */
  showTheme(theme: ThemePreference): void;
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

/** A theme, as the window and the toolbar send it. */
export const ThemeSchema = z.enum([
  "system",
  "light",
  "dark",
] as const satisfies readonly ThemePreference[]);

/** The windows' subscriptions, which the server waits for when it closes. */
export type Subscriptions = {
  /** Resolves when the server closes: a subscription then sends the update
   * it still owes, and ends. */
  readonly closing: Promise<void>;
  /** Each open subscription, until it has ended. */
  readonly open: Set<Promise<void>>;
};

const t = initTRPC
  .context<{
    /** The recorder, once it has started: a window may connect before. */
    readonly target: Promise<WindowTarget>;
    readonly subscriptions: Subscriptions;
  }>()
  .create();

/**
 * The window's channel, as the contract names it: the mutation `send` takes
 * a command and answers it, the mutation `showTheme` takes the theme the
 * window is on, and the subscription `updates` gives the full state first and
 * then every change. Only the newest update waiting to be sent is sent: each
 * is the full state.
 */
export const windowChannelRouter = t.router({
  send: t.procedure
    .input(CommandSchema)
    .mutation(async ({ ctx, input }) => (await ctx.target).send(input)),
  showTheme: t.procedure
    .input(ThemeSchema)
    .mutation(async ({ ctx, input }) => (await ctx.target).showTheme(input)),
  updates: t.procedure.subscription(async function* ({ ctx, signal }) {
    const { open, closing } = ctx.subscriptions;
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
          yield update;
          continue;
        }
        // The last update is sent: there is nothing more to tell.
        if (closed) return;
        await new Promise<void>((resolve) => (wake = resolve));
        wake = undefined;
      }
    } finally {
      unsubscribe();
      // Stryker disable next-line CallExpression: an ended subscription left in the set does not hold up closing; deleting it keeps the set small
      open.delete(subscription);
      ended();
    }
  }),
});
