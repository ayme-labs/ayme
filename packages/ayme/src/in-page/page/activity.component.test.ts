import { createPage } from "@ayme-dev/playwright-lite";
import { afterEach, beforeEach, expect, it } from "vitest";

import { watchActivity } from "./activity";

// Playwright's highlight adds an overlay host under <html> and moves boxes in
// it. That is no activity of the page: a settle wait must not be extended by it.

const page = createPage();
const button = page.getByRole("button", { name: "Save" });
const style = { outline: "2px dashed #d9a441" };
let stop: (() => void) | undefined;

beforeEach(() => {
  document.body.insertAdjacentHTML(
    "beforeend",
    '<main id="host"><button>Save</button></main>'
  );
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  await page.hideHighlight();
  document.querySelector("#host")?.remove();
});

const quiet = () => new Promise((resolve) => setTimeout(resolve, 300));

it("a highlight's overlay is no page activity", async () => {
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));

  await button.highlight({ style });
  await quiet();
  await page.hideHighlight();
  await quiet();

  expect(activity).toBe(0);
});

it("a change of the app still is", async () => {
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));

  await button.highlight({ style });
  document.querySelector("#host")!.append(document.createElement("p"));
  await quiet();

  expect(activity).toBeGreaterThan(0);
});

const quarterLater = { delay: 250, duration: 750 };
it.each([
  ["one that plays, its delay included", quarterLater, () => {}, [1_000]],
  ["one at twice the speed", 1_000, (it) => (it.playbackRate = 2), [500]],
  [
    "one that plays backwards",
    1_000,
    (it) => {
      it.currentTime = 600;
      it.playbackRate = -1;
    },
    [600],
  ],
  [
    "one at no speed that holds its last state",
    { duration: 1_000, fill: "forwards" },
    (it) => {
      it.playbackRate = 0;
      it.currentTime = 1_500;
    },
    [],
  ],
  [
    "one without an end",
    { duration: 1_000, iterations: Infinity },
    () => {},
    [Infinity],
  ],
  ["one that is paused", 1_000, (it) => it.pause(), []],
  [
    "one that ended and holds its last state",
    { duration: 1_000, fill: "forwards" },
    (it) => it.finish(),
    [],
  ],
] satisfies [
  string,
  number | KeyframeAnimationOptions,
  (animation: Animation) => unknown,
  number[],
][])(
  "tells how much longer an animation takes: %s",
  async (_what, options, change, left) => {
    const animation = document
      .querySelector("#host")!
      .animate({ opacity: [0, 1] }, options);
    await animation.ready;
    change(animation);

    const underWay = watchActivity(document).underWay!();

    expect(underWay).toHaveLength(left.length);
    underWay.forEach((ms, index) => {
      expect(Math.round(ms)).toBeLessThanOrEqual(left[index]!);
      expect(ms).toBeGreaterThanOrEqual(left[index]! - 200);
    });
  }
);

it("tells of no end for an animation a scroll drives", async () => {
  const host = document.querySelector<HTMLElement>("#host")!;
  host.style.height = "300vh";
  const animation = host.animate(
    { opacity: [0, 1] },
    { timeline: new ScrollTimeline() }
  );
  await animation.ready;

  expect(animation.playState).toBe("running");
  expect(watchActivity(document).underWay!()).toEqual([]);
});
