import type { ReactElement } from "react";

import { Tip } from "../../shared/view";

/** What a row not on the page says: that, and why when Page Object Code threw. */
export function notPresent(threw?: string) {
  return threw === undefined ? "Not present" : `Not present. ${threw}`;
}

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
      label={notPresent(threw)}
      description={description}
      off={live !== false}
    >
      {children}
    </Tip>
  );
}
