import { stripVTControlCharacters } from "node:util";

import type { Unactionable } from "../../session/domain";

// The first line of the log of a call on a locator, as Playwright words it;
// a navigation's, such as `waiting for navigation until "load"`, names none.
const WAITING =
  /^ {2}- waiting for ((?:locator|getBy\w+|frameLocator)\(.+?)(?: to be (?:attached|visible))?$/;

// The reasons ayme knows, on a line after the last attempt's header. Any
// other reason there, such as `element is inert` or a wording of a later
// Playwright, gets no line, so the answer never names a stale reason.
const REASON =
  /(?:- |\d+ × )(?:element is not visible|(.+) intercepts pointer events)$/;

/**
 * Why Playwright could not act on an element, read from the call log of a
 * `TimeoutError` named `name` with `message`: the locator it waited for, and
 * the reason the log's last attempt gives, when ayme knows it. Undefined for
 * any other error, and when the last attempt gives no reason ayme knows.
 */
export function unactionableIn(
  name: string,
  message: string
): Unactionable | undefined {
  if (name !== "TimeoutError") return undefined;
  // Playwright dims the call log for a terminal.
  const [, log] = stripVTControlCharacters(message).split("\nCall log:\n");
  if (log === undefined) return undefined;
  const lines = log.split("\n");
  const locator = WAITING.exec(lines[0]!)?.[1];
  if (locator === undefined) return undefined;
  if (!lines.some((line) => line.includes("- locator resolved to ")))
    return { locator, reason: "missing" };
  const attempt = lines.findLastIndex((line) =>
    line.includes("waiting for element to be ")
  );
  if (attempt === -1) return undefined;
  const reason = lines.slice(attempt + 1).findLast((line) => REASON.test(line));
  if (reason === undefined) return undefined;
  const by = REASON.exec(reason)![1];
  return by === undefined
    ? { locator, reason: "hidden" }
    : { locator, reason: "covered", by };
}
