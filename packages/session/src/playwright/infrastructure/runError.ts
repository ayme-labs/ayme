import {
  ActionNotStarted,
  RunError,
  unactionableLine,
  type PageObjectCodeFailure,
} from "../../session/domain";
import { unactionableIn } from "./callLog";
import { LeftUncaught } from "./runUncaught";

/**
 * Why a Run of the project's Node Host failed, as an agent reads it: the
 * error's message, after its name unless that is plain
 * "Error", below a plain line that says why Playwright could not act on an
 * element when its call log says so, and how the Page Object Tree changed
 * while the Run ran. The
 * error comes from the project's own copy of ayme, so it is read by its
 * fields, never by its class. One its code left uncaught keeps the Run's
 * work, still going. A Run whose action had not `acted` is an
 * {@link ActionNotStarted}, which keeps the Page Object Code that threw on
 * its page, as its error lists it.
 */
export function runErrorOf(cause: unknown, acted = true): RunError {
  const Failed = acted ? RunError : ActionNotStarted;
  if (cause instanceof LeftUncaught) {
    const { message, changes, failures } = runErrorOf(cause.error, acted);
    return new Failed(message, changes, cause.ended, failures);
  }
  if (!(cause instanceof Error)) return new Failed(String(cause));
  const { name, message } = cause;
  const { changes } = cause as { changes?: unknown };
  const told = !name || name === "Error" ? message : `${name}: ${message}`;
  const unactionable = unactionableIn(name, message);
  return new Failed(
    unactionable ? `${unactionableLine(unactionable)}\n${told}` : told,
    typeof changes === "string" && changes !== "" ? changes : undefined,
    undefined,
    acted ? undefined : failuresOf(cause)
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
