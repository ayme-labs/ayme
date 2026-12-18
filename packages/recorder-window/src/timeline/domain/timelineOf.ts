import type { RecorderState } from "@ayme-dev/recorder/contract";

/** What the timeline shows of the recorder's state: no Visit, no command
 * that applies and no warning before the state is known. */
export function timelineOf(state: RecorderState | null) {
  return state
    ? {
        visits: state.visits,
        commands: state.commands,
        warnings: state.warnings,
      }
    : { visits: [], commands: [], warnings: [] };
}
