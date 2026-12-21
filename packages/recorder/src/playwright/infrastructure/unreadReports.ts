import type { BrowserSignal } from "../../session/domain";
import type { InteractionReport, PageId } from "../../timeline/domain";
import { valuesOf, type PlaywrightAction } from "./playwrightRecorder";

const isPlain = (value: unknown) =>
  ["string", "number", "boolean"].includes(typeof value);

/**
 * A report as told when the adapter could not read it: its type and the
 * plain values Playwright gave of the input, as a click's button and count
 * or an upload's files, with no element. It keeps the report's place among
 * the others: the lifecycle gives each report to the oldest input of its
 * kind still waiting for one, so a report left out would go to the input
 * after it.
 */
export function bareReportOf(action: PlaywrightAction): InteractionReport {
  const values = Object.entries(valuesOf(action)).filter(
    ([, value]) =>
      isPlain(value) || (Array.isArray(value) && value.every(isPlain))
  );
  return {
    type: action.name,
    selector: null,
    target: null,
    values: Object.fromEntries(values),
  };
}

/** An error as text, for a bug report. Anything can be thrown, also a
 * value no text can be made of. */
function shown(cause: unknown): string {
  try {
    // Made text here, where a throw is caught: a message can be any value.
    return `${cause instanceof Error ? cause.message : cause}`;
  } catch {
    return "an error that cannot be shown";
  }
}

/** A report told as far as the adapter read it, after its own error: its
 * entry lists its target as incomplete and carries that error. It is told
 * without its element, or without what the adapter reads of the page
 * besides, as an element's ancestors or a picked element's ref. */
export const toldInPart = (
  report: InteractionReport,
  cause: unknown
): InteractionReport => ({
  ...report,
  incomplete: ["targetRef"],
  detail: shown(cause),
});

/** A report Playwright gave that could not be read in full, with no place
 * among the others: the error, for the package's Recording Gap, and the
 * page it is of when that is known. */
export const reportLost = (cause: unknown, page?: PageId): BrowserSignal => ({
  kind: "reportLost",
  detail: shown(cause),
  ...(page ? { page } : {}),
});

/** What is told of a report of `page`, the open page it is of if any,
 * that could not be read: the report told bare and marked as read in part,
 * when one keeps its place (`bareReportOf`); a revision lost, for the
 * lifecycle to tie to the typing it is of; or else a report lost. A report
 * of no open page has no place to keep. */
export function toldOfUnread(
  page: PageId | undefined,
  unread: {
    readonly action: PlaywrightAction | undefined;
    readonly revision: boolean;
    readonly cause: unknown;
  }
): BrowserSignal {
  const { action, revision, cause } = unread;
  if (page && revision)
    return {
      kind: "revisionLost",
      page,
      ...(action ? { type: action.name } : {}),
      detail: shown(cause),
    };
  if (!page || !action) return reportLost(cause, page);
  return {
    kind: "interactionReported",
    page,
    report: toldInPart(bareReportOf(action), cause),
  };
}
