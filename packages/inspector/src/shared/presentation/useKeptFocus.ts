import { useLayoutEffect, useRef } from "react";

/**
 * Keeps the keyboard's place among controls that carry a `data-focus-key`,
 * inside the element that gets the ref. A control that moves to another group
 * is drawn anew there, which would drop its focus.
 */
export function useKeptFocus<T extends HTMLElement>() {
  const container = useRef<T>(null);
  const focused = focusedKey(container.current);
  useLayoutEffect(() => {
    if (focused === undefined || focusedKey(container.current) === focused)
      return;
    container.current
      ?.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focused)}"]`)
      // The person did not ask for the list to scroll.
      ?.focus({ preventScroll: true });
  });
  return container;
}

/** The key of the control that has focus, before this render moves it. */
function focusedKey(container: HTMLElement | null) {
  const root = container?.getRootNode() as Document | ShadowRoot | undefined;
  const active = root?.activeElement;
  if (!active || !container?.contains(active)) return undefined;
  return active.getAttribute("data-focus-key") ?? undefined;
}
