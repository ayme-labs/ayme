import type { ReactElement } from "react";

import { Tip } from "@ayme-dev/design-system/components/tip";

/** What a row not on the page says: that, and why when Page Object Code threw. */
export function notPresent(threw?: string) {
  return threw === undefined ? "Not present" : `Not present. ${threw}`;
}

/**
 * `notPresent` with the error's first line only, for a row's description:
 * assistive technology reads a description whole, and an error's call log
 * can run to thousands of characters.
 */
export function notPresentBriefly(threw?: string) {
  return notPresent(threw?.split("\n", 1)[0]);
}

/**
 * The classes that keep a long error to a few wrapped lines, where an
 * unbroken one ran past its box and a call log made a row hundreds of
 * pixels tall. `ayme page-objects` prints it whole.
 */
export const clampedError = "line-clamp-4 wrap-anywhere";

/**
 * A row's presence: one that is not on the page says so when hovered, and
 * why when Page Object Code threw. One that is says nothing, since being
 * there is what a row means. The tooltip stays mounted either way, so a row
 * whose presence changes keeps its focus.
 */
export function Missing({
  live,
  threw,
  description,
  children,
}: {
  /** Undefined where presence doesn't apply. */
  live: boolean | undefined;
  /** The sentence of the Page Object Code that threw, which left it absent. */
  threw?: string;
  /** The row's whole description, which assistive technology reads. */
  description?: string;
  children: ReactElement;
}) {
  return (
    <Tip
      label={<span className={clampedError}>{notPresent(threw)}</span>}
      description={description ?? notPresentBriefly(threw)}
      off={live !== false}
    >
      {children}
    </Tip>
  );
}
