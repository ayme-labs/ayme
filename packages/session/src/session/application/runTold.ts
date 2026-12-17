import { Context, Effect } from "effect";

/** Where a Host puts how to record in its Run what the Run's Caller was
 * answered: the Session reads it once the answer is decided, whichever
 * of the Run, a dialog or the Tab's close decided it. */
export const RunTold = Context.Reference<{ tell: (told: Error) => void }>(
  "@ayme-dev/session/session/RunTold",
  { defaultValue: () => ({ tell: () => {} }) }
);

/** `work`, whose Run records the error `work` fails with, as its Caller
 * is answered with it. */
export const tellingItsRun = <A, E extends Error, R>(
  work: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    const told: { tell: (told: Error) => void } = { tell: () => {} };
    return work.pipe(
      Effect.provideService(RunTold, told),
      Effect.tapError((error) => Effect.sync(() => told.tell(error)))
    );
  });
