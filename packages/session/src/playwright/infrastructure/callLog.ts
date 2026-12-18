import { stripVTControlCharacters } from "node:util";

import type { Unactionable } from "../../session/domain";

// A line of Playwright's call log that says why it could not act on the
// element, as Playwright words it; any other wording is a reason ayme does
// not know, so it says nothing of it.
const REASON =
  /- (?:element is (?:not \w+|outside of the viewport)|(.+) intercepts pointer events)$/;

/**
 * Why Playwright could not act on an element, read from the call log of a
 * `TimeoutError` named `name` with `message`: the locator it waited for, and
 * the last reason the log gives, when ayme knows it. Undefined for any other
 * error, and when the last reason is one ayme does not know.
 */
export function unactionableIn(
  name: string,
  message: string
): Unactionable | undefined {
  if (name !== "TimeoutError") return undefined;
  // Playwright dims the call log for a terminal.
  const log = stripVTControlCharacters(message).split("\nCall log:\n")[1];
  const lines = log?.split("\n") ?? [];
  const locator =
    /^ {2}- waiting for (.+?)(?: to be (?:attached|visible))?$/.exec(
      lines[0] ?? ""
    )?.[1];
  if (locator === undefined) return undefined;
  if (!lines.some((line) => line.includes("- locator resolved to ")))
    return { locator, reason: "missing" };
  const last = lines.findLast((line) => REASON.test(line));
  if (last === undefined) return undefined;
  const by = REASON.exec(last)![1];
  if (by !== undefined) return { locator, reason: "covered", by };
  return last.endsWith("- element is not visible")
    ? { locator, reason: "hidden" }
    : undefined;
}
