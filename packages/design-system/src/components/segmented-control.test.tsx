// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SegmentedControl, SegmentedControlItem } from "./segmented-control";

const roots: Root[] = [];

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
});

type View = "page" | "model" | "tools";

/** Renders a lens switch that keeps its selection in state, as callers do. */
function renderSwitch(initial: View = "model") {
  const onValueChange = vi.fn<(value: View) => void>();
  function Harness() {
    const [value, setValue] = useState<View>(initial);
    return (
      <SegmentedControl
        aria-label="Lens"
        value={value}
        onValueChange={(next) => {
          onValueChange(next);
          setValue(next);
        }}
      >
        <SegmentedControlItem value="page">Page</SegmentedControlItem>
        <SegmentedControlItem value="model">Model</SegmentedControlItem>
        <SegmentedControlItem value="tools">Tools</SegmentedControlItem>
      </SegmentedControl>
    );
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(<Harness />));
  return { onValueChange };
}

const group = () => document.querySelector('[role="radiogroup"]');
const option = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (radio) => radio.textContent === name
  )!;
const checked = () =>
  [...document.querySelectorAll('[role="radio"][aria-checked="true"]')].map(
    (radio) => radio.textContent
  );

/** Presses a key on the focused option, the way a browser delivers it. */
async function press(key: string) {
  const target = document.activeElement!;
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    // Roving focus moves focus on the next task.
    await new Promise((resolve) => setTimeout(resolve));
  });
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
  });
}

describe("SegmentedControl", () => {
  it("is a radio group named by its label, one radio per option", () => {
    renderSwitch();

    expect(group()?.getAttribute("aria-label")).toBe("Lens");
    expect(
      [...group()!.querySelectorAll('[role="radio"]')].map(
        (radio) => radio.textContent
      )
    ).toEqual(["Page", "Model", "Tools"]);
  });

  it("checks the selected option and no other", () => {
    renderSwitch("model");

    expect(checked()).toEqual(["Model"]);
  });

  it("selects the option clicked", () => {
    const { onValueChange } = renderSwitch("model");

    act(() => option("Tools").click());

    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("tools");
    expect(checked()).toEqual(["Tools"]);
  });

  it("keeps the selection when the selected option is clicked again", () => {
    const { onValueChange } = renderSwitch("model");

    act(() => option("Model").click());

    expect(onValueChange).not.toHaveBeenCalled();
    expect(checked()).toEqual(["Model"]);
  });

  it("is one Tab stop, which enters at the selected option", () => {
    renderSwitch("model");
    const tabbable = [
      ...document.querySelectorAll<HTMLElement>("button, [tabindex]"),
    ].filter((element) => element.tabIndex >= 0);
    expect(tabbable).toHaveLength(1);

    act(() => tabbable[0].focus());

    expect(document.activeElement).toBe(option("Model"));
  });

  it("moves the selection with the arrow keys, wrapping at the ends", async () => {
    const { onValueChange } = renderSwitch("model");
    act(() => option("Model").focus());

    await press("ArrowRight");
    expect(document.activeElement).toBe(option("Tools"));
    expect(checked()).toEqual(["Tools"]);

    await press("ArrowRight");
    expect(document.activeElement).toBe(option("Page"));
    expect(checked()).toEqual(["Page"]);

    await press("ArrowLeft");
    expect(checked()).toEqual(["Tools"]);
    expect(onValueChange.mock.calls).toEqual([["tools"], ["page"], ["tools"]]);
  });
});
