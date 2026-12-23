import { navigatedToInvalidUrl } from "@ayme-dev/browser";

import {
  ActionNotStarted,
  RunError,
  type PageObjectCodeFailure,
} from "../../session/domain";
import { LeftUncaught } from "./runUncaught";

/**
 * Why a Run of the project's Node Host failed, as an agent reads it: the
 * error's message, after its name unless that is plain
 * "Error", and how the Page Object Tree changed while the Run ran. The
 * error comes from the project's own copy of ayme, so it is read by its
 * fields, never by its class. One its code left uncaught keeps the Run's
 * work, still going. A Run whose action had not `acted` is an
 * {@link ActionNotStarted}, which keeps the Page Object Code that threw on
 * its page, as its error lists it.
 */
export function runErrorOf(cause: unknown, acted = true): RunError {
  const Failed = acted ? RunError : ActionNotStarted;
  if (cause instanceof LeftUncaught) {
    const { message, changes, failures, invalidUrl } = runErrorOf(
      cause.error,
      acted
    );
    return new Failed(message, changes, cause.ended, failures, invalidUrl);
  }
  if (!(cause instanceof Error)) return new Failed(String(cause));
  const { name, message } = cause;
  const { changes } = cause as { changes?: unknown };
  return new Failed(
    !name || name === "Error" ? message : `${name}: ${message}`,
    typeof changes === "string" && changes !== "" ? changes : undefined,
    undefined,
    acted ? undefined : failuresOf(cause),
    navigatedToInvalidUrl(message) || undefined
  );
}

function failuresOf(
  error: Error
): readonly PageObjectCodeFailure[] | undefined {
  const { pageObjectCodeFailures } = error as {
    pageObjectCodeFailures?: unknown;
  };
  return Array.isArray(pageObjectCodeFailures)
    ? (pageObjectCodeFailures as PageObjectCodeFailure[])
    : undefined;
}
