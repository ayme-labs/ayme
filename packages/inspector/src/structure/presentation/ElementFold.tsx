import type { ReactNode } from "react";

import { ElementFoldView } from "../view";
import { useElementFold } from "./useElementFold";

/** A Page Object's root element, folded under the Page Object's detail. */
export function ElementFold({
  elementRef,
  children,
}: {
  elementRef: string;
  children: ReactNode;
}) {
  return (
    <ElementFoldView elementRef={elementRef} {...useElementFold()}>
      {children}
    </ElementFoldView>
  );
}
