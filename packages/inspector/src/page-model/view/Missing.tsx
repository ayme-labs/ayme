import type { ReactElement } from "react";

import { Tip } from "../../shared/view";

/**
 * A row's presence: one that is not on the page says so when hovered. One
 * that is says nothing, since being there is what a row means.
 */
export function Missing({
  live,
  children,
}: {
  /** Undefined where presence doesn't apply. */
  live: boolean | undefined;
  children: ReactElement;
}) {
  return live === false ? <Tip label="Not present">{children}</Tip> : children;
}
