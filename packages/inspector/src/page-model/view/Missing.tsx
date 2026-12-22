import type { ReactElement } from "react";

import { Tip } from "@ayme-dev/design-system/components/tip";

/**
 * A row's presence: one that is not on the page says so when hovered. One
 * that is says nothing, since being there is what a row means. The tooltip
 * stays mounted either way, so a row whose presence changes keeps its focus.
 */
export function Missing({
  live,
  description,
  children,
}: {
  /** Undefined where presence doesn't apply. */
  live: boolean | undefined;
  /** The row's whole description, which assistive technology reads. */
  description?: string;
  children: ReactElement;
}) {
  return (
    <Tip label="Not present" description={description} off={live !== false}>
      {children}
    </Tip>
  );
}
