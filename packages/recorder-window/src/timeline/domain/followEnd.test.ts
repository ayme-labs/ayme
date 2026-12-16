import { describe, expect, it } from "vitest";

import { arrived, atEnd, follows, glide } from "./followEnd";

// A list 1000 pixels tall in a window that shows 600 of them: its end shows
// at 400 down.
const at = (top: number) => ({ top, shown: 600, height: 1000 });

describe("the end of the list", () => {
  it("shows at the end, and within two pixels of it", () => {
    expect(atEnd(at(400))).toBe(true);
    expect(atEnd(at(398))).toBe(true);
    expect(atEnd(at(397.5))).toBe(false);
  });

  it("shows on a list shorter than the window", () => {
    expect(atEnd({ top: 0, shown: 600, height: 300 })).toBe(true);
  });
});

describe("following new steps", () => {
  it("starts again at the end, whether it followed or not", () => {
    expect(follows(false, 100, at(400))).toBe(true);
    expect(follows(true, 500, at(400))).toBe(true);
  });

  it("stops once the person moves the list up", () => {
    expect(follows(true, 300, at(299))).toBe(false);
  });

  it("goes on while the list moves down toward the end", () => {
    expect(follows(true, 300, at(300))).toBe(true);
    expect(follows(true, 300, at(350))).toBe(true);
  });

  it("does not start before the end when the person moves down", () => {
    expect(follows(false, 300, at(350))).toBe(false);
  });
});

describe("a glide to the end", () => {
  /** Where a glide from rest at 0 to an end 100 down is, frame by frame at
   * 60 a second, until it arrives. */
  function frames(end = 100) {
    const tops: number[] = [];
    let moving = { top: 0, speed: 0 };
    while (!arrived(moving, end) && tops.length < 120) {
      moving = glide(moving, end, 1 / 60);
      tops.push(moving.top);
    }
    return tops;
  }

  it("eases in and out, and never passes the end", () => {
    const tops = frames();
    const steps = tops.map((top, index) => top - (tops[index - 1] ?? 0));
    expect(steps.every((step) => step > 0)).toBe(true);
    expect(tops.every((top) => top <= 100)).toBe(true);
    const fastest = steps.indexOf(Math.max(...steps));
    expect(fastest).toBeGreaterThan(0);
    expect(fastest).toBeLessThan(steps.length - 1);
  });

  it("covers most of the way in about a quarter of a second, and arrives within half a second", () => {
    const tops = frames();
    expect(tops[15]!).toBeGreaterThan(90);
    expect(tops.length).toBeLessThanOrEqual(30);
  });

  it("keeps moving, without stopping or turning back, when the end moves on", () => {
    let moving = { top: 0, speed: 0 };
    for (let frame = 0; frame < 10; frame++)
      moving = glide(moving, 100, 1 / 60);
    const before = moving;
    moving = glide(moving, 160, 1 / 60);
    expect(moving.speed).toBeGreaterThan(before.speed);
    expect(moving.top).toBeGreaterThan(before.top);
  });

  it("stays put at the end", () => {
    expect(glide({ top: 100, speed: 0 }, 100, 1 / 60)).toEqual({
      top: 100,
      speed: 0,
    });
  });

  it("arrives within a pixel of the end, or past it", () => {
    expect(arrived({ top: 99.1, speed: 50 }, 100)).toBe(true);
    expect(arrived({ top: 101, speed: 50 }, 100)).toBe(true);
    expect(arrived({ top: 99, speed: 0 }, 100)).toBe(false);
  });
});
