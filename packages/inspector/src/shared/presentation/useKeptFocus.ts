import { useLayoutEffect, useRef } from "react";

/**
 * Keeps the keyboard's place among controls that carry a `data-focus-key`,
 * inside the element that gets the ref. A control that moves to another group
 * is drawn anew there, which would drop its focus.
 */
export function useKeptFocus<T extends HTMLElement>() {
  const container = useRef<T>(null);
  // The control that has focus before this render moves it. Not by `:focus`,
  // which matches nothing while the person is in another window.
  const focused = controls(container.current).find(
    (control) =>
      (control.getRootNode() as Document | ShadowRoot).activeElement === control
  )?.dataset.focusKey;
  useLayoutEffect(() => {
    controls(container.current)
      .find(({ dataset }) => dataset.focusKey === focused)
      // The person did not ask for the list to scroll.
      ?.focus({ preventScroll: true });
  });
  return container;
}

const controls = (container: HTMLElement | null) => [
  ...(container?.querySelectorAll<HTMLElement>("[data-focus-key]") ?? []),
];
