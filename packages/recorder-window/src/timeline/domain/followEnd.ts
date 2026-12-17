/** Where the list is scrolled: how far down it is, how much of it shows,
 * and how tall it is, in CSS pixels. */
export type Scroll = {
  readonly top: number;
  readonly shown: number;
  readonly height: number;
};

/** How far from its end the list still counts as at it, so that a
 * fraction of a pixel left by zoom or rounding does not stop it following. */
const SLACK = 2;

/** Whether the list shows its end. */
export const atEnd = ({ top, shown, height }: Scroll) =>
  top + shown >= height - SLACK;

/**
 * Whether the list follows new steps once it has scrolled from `from` to
 * `scroll`. It does at the end. It stops once the person moves it up, and
 * goes on while it moves down toward the end, as it does while it follows.
 */
export const follows = (following: boolean, from: number, scroll: Scroll) =>
  atEnd(scroll) || (following && scroll.top >= from);

/** A glide toward the end: where it is, in pixels down, and how fast it
 * moves down, in pixels a second. */
export type Glide = { readonly top: number; readonly speed: number };

/** How firmly a glide is pulled to the end, a second: from rest, it covers
 * 95% of the way in about 260 ms and comes to rest in about 400 ms. */
const PULL = 18;

/**
 * Where a glide is `seconds` later, pulled toward `end` as a critically
 * damped spring: it eases in and out, and never passes an end that stays
 * put. When the end moves on, as what a step changed makes it taller, the
 * glide keeps its speed and bends toward the new end, as one movement.
 */
export function glide({ top, speed }: Glide, end: number, seconds: number) {
  const away = top - end;
  const pulled = speed + PULL * away;
  const decay = Math.exp(-PULL * seconds);
  return {
    top: end + (away + pulled * seconds) * decay,
    speed: (speed - PULL * pulled * seconds) * decay,
  };
}

/** Whether a glide is within a pixel of `end`, or past it: the list cannot
 * scroll past its end, and creeping the last pixel reads as a second
 * movement. */
export const arrived = ({ top }: Glide, end: number) => end - top < 1;
