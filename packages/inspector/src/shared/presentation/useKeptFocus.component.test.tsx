import { useEffect, useState } from "react";
import { afterEach, expect, it } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import { renderPart } from "../../../testing/renderPart";
import { useKeptFocus } from "./useKeptFocus";

const page = createPage();
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

let move!: () => void;

/** A box that scrolls, whose one control moves out of view, to its end. */
function Box({ label }: { label: string }) {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    move = () => setMoved(true);
  }, []);
  const control = (
    <button data-focus-key="Eggs" aria-label={`${label} ${moved}`}>
      Eggs
    </button>
  );
  return (
    <div
      ref={useKeptFocus<HTMLDivElement>()}
      role="group"
      aria-label={label}
      className="h-10 overflow-auto"
    >
      <div className="h-96">{!moved && control}</div>
      <div>{moved && control}</div>
    </div>
  );
}

const button = (name: string) => page.getByRole("button", { name });
const focused = (name: string) =>
  button(name).evaluate(
    (control) => (control.getRootNode() as Document).activeElement === control
  );

it("follows a control that has focus where it moves, without scrolling to it", async () => {
  unmounts.push(renderPart(<Box label="Fridge" />));
  await button("Fridge false").press("Shift");

  move();

  await expect.poll(() => button("Fridge true").count()).toBe(1);
  expect(await focused("Fridge true")).toBe(true);
  expect(
    await page
      .getByRole("group", { name: "Fridge" })
      .evaluate((box) => box.scrollTop)
  ).toBe(0);
});

it("leaves the focus on a control elsewhere that has the same key", async () => {
  unmounts.push(
    renderPart(
      <>
        <Box label="Pantry" />
        <Box label="Fridge" />
      </>
    )
  );
  await button("Pantry false").press("Shift");

  // The box set up last, so the Fridge.
  move();

  await expect.poll(() => button("Fridge true").count()).toBe(1);
  expect(await focused("Pantry false")).toBe(true);
});
