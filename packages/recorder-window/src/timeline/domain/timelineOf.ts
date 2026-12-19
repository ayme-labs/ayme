import type {
  RecorderState,
  UnverifiedPlaywright,
} from "@ayme-dev/recorder/contract";

/** That the project's Playwright is newer than ayme supports, as the window
 * says it above the first page. */
export const playwrightNewer = ({
  version,
  supportedUpTo,
}: UnverifiedPlaywright): string =>
  `Playwright ${version} is newer than ayme supports (up to ${supportedUpTo}). Recording works, but a step may be missed or misread.`;

/** What the timeline shows of the recorder's state: no Visit, no command
 * that applies and nothing of the setup, before the state is known. `setup`
 * is what it says above the first page of a problem with the setup; the
 * one there is, is a Playwright newer than supported. */
export function timelineOf(state: RecorderState | null): {
  visits: RecorderState["visits"];
  commands: RecorderState["commands"];
  setup?: string;
} {
  return state
    ? {
        visits: state.visits,
        commands: state.commands,
        ...(state.playwright
          ? { setup: playwrightNewer(state.playwright) }
          : {}),
      }
    : { visits: [], commands: [] };
}
