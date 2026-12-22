import type { KeyboardEvent } from "react";

const moves: Partial<Record<string, (at: number) => number>> = {
  ArrowRight: (at) => at + 1,
  ArrowDown: (at) => at + 1,
  ArrowLeft: (at) => at - 1,
  ArrowUp: (at) => at - 1,
  Home: () => 0,
  End: () => -1,
};

/**
 * The keys of a radio group of buttons: the arrow keys pick the radio before
 * or after the focused one, round the ends, and Home and End the first and
 * the last. A modified key belongs to the browser or the page.
 */
export function pickByKey(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const radios = [
    ...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'),
  ];
  const at = radios.indexOf(event.target as HTMLElement);
  const to = moves[event.key]?.(at);
  // Among the radios may be other buttons, whose keys pick nothing.
  if (at < 0 || to === undefined) return;
  event.preventDefault();
  const radio = radios.at(to % radios.length)!;
  radio.focus();
  radio.click();
}
