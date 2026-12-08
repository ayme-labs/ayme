// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SegmentedControl } from "./segmented-control";

const roots: Root[] = [];

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
});

type View = "page" | "model" | "tools";

/**
 * Renders a lens switch that keeps its selection in state, as callers do,
 * in the document or, with `shadow`, inside a closed shadow root as the
 * Inspector mounts it. Returns where to look for it.
 */
function renderSwitch(
  initial: View | "" = "model",
  { shadow = false, inForm = false, count = 3 } = {}
) {
  const onValueChange = vi.fn<(value: View | "") => void>();
  function Harness() {
    const [value, setValue] = useState<View | "">(initial);
    const control = (
      <SegmentedControl
        aria-label="Lens"
        value={value}
        onValueChange={(next) => {
          onValueChange(next);
          setValue(next);
        }}
        options={(
          [
            { value: "page", label: "Page" },
            { value: "model", label: "Model" },
            { value: "tools", label: "Tools" },
          ] as const
        ).slice(0, count)}
      />
    );
    return inForm ? <form>{control}</form> : control;
  }
  const host = document.createElement("div");
  document.body.append(host);
  const scope = shadow ? host.attachShadow({ mode: "closed" }) : document;
  const container = document.createElement("div");
  (shadow ? scope : document.body).append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(<Harness />));

  const option = (name: string) =>
    [...scope.querySelectorAll<HTMLElement>('[role="radio"]')].find(
      (radio) => radio.textContent === name
    )!;
  return {
    onValueChange,
    group: () => scope.querySelector('[role="radiogroup"]'),
    option,
    checked: () =>
      [...scope.querySelectorAll('[role="radio"][aria-checked="true"]')].map(
        (radio) => radio.textContent
      ),
    tabbable: () =>
      [...scope.querySelectorAll<HTMLElement>("button, [tabindex]")].filter(
        (element) => element.tabIndex >= 0
      ),
    focused: () => scope.activeElement,
    form: () => scope.querySelector("form"),
    /**
     * Presses a key on the focused option, the way a browser delivers it.
     * Returns whether the control took the key, so the page does not also
     * scroll on it.
     */
    press(key: string, modifiers: KeyboardEventInit = {}) {
      const target = scope.activeElement!;
      let taken = false;
      act(() => {
        taken = !target.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            composed: true,
            cancelable: true,
            ...modifiers,
          })
        );
      });
      act(() => {
        target.dispatchEvent(
          new KeyboardEvent("keyup", { key, bubbles: true, composed: true })
        );
      });
      return taken;
    },
  };
}

describe("SegmentedControl", () => {
  it("is a radio group named by its label, one radio per option", () => {
    const { group } = renderSwitch();

    expect(group()?.getAttribute("aria-label")).toBe("Lens");
    expect(
      [...group()!.querySelectorAll('[role="radio"]')].map(
        (radio) => radio.textContent
      )
    ).toEqual(["Page", "Model", "Tools"]);
  });

  it("checks the selected option and no other", () => {
    const { checked } = renderSwitch("model");

    expect(checked()).toEqual(["Model"]);
  });

  it("selects the option clicked", () => {
    const { onValueChange, option, checked } = renderSwitch("model");

    act(() => option("Tools").click());

    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("tools");
    expect(checked()).toEqual(["Tools"]);
  });

  it("keeps the selection when the selected option is clicked again", () => {
    const { onValueChange, option, checked } = renderSwitch("model");

    act(() => option("Model").click());

    expect(onValueChange).not.toHaveBeenCalled();
    expect(checked()).toEqual(["Model"]);
  });

  it("is one Tab stop, which enters at the selected option", () => {
    const { tabbable, option } = renderSwitch("model");

    expect(tabbable()).toEqual([option("Model")]);
  });

  it("enters at the first option while none is selected", () => {
    const { tabbable, option } = renderSwitch("");

    expect(tabbable()).toEqual([option("Page")]);
  });

  it("leaves a modified arrow key to the browser", () => {
    const { onValueChange, option, focused, press } = renderSwitch("model");
    act(() => option("Model").focus());

    expect(press("ArrowRight", { altKey: true })).toBe(false);

    expect(onValueChange).not.toHaveBeenCalled();
    expect(focused()).toBe(option("Model"));
  });

  it("moves the selection with the arrow keys, wrapping at the ends", () => {
    const { onValueChange, option, checked, focused, press } =
      renderSwitch("model");
    act(() => option("Model").focus());

    expect(press("ArrowRight")).toBe(true);
    expect(focused()).toBe(option("Tools"));
    expect(checked()).toEqual(["Tools"]);

    press("ArrowDown");
    expect(focused()).toBe(option("Page"));
    expect(checked()).toEqual(["Page"]);

    press("ArrowLeft");
    expect(focused()).toBe(option("Tools"));
    press("ArrowUp");
    expect(checked()).toEqual(["Model"]);
    expect(onValueChange.mock.calls).toEqual([
      ["tools"],
      ["page"],
      ["tools"],
      ["model"],
    ]);
  });

  it("with one option, an arrow key changes nothing", () => {
    const { onValueChange, option, press } = renderSwitch("page", { count: 1 });
    act(() => option("Page").focus());

    press("ArrowRight");

    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("with no options, is an empty group with no Tab stop", () => {
    const { group, tabbable } = renderSwitch("", { count: 0 });

    expect(group()).not.toBeNull();
    expect(tabbable()).toEqual([]);
  });

  it("moves once per arrow press inside a closed shadow root", () => {
    const { onValueChange, option, checked, focused, tabbable, press } =
      renderSwitch("model", { shadow: true });
    expect(tabbable()).toEqual([option("Model")]);
    act(() => option("Model").focus());

    press("ArrowRight");

    expect(focused()).toBe(option("Tools"));
    expect(checked()).toEqual(["Tools"]);
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("tools");
  });

  it("inside a form, neither submits it nor adds a field to it", () => {
    const { option, form, press } = renderSwitch("model", { inForm: true });
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    form()!.addEventListener("submit", onSubmit);

    act(() => option("Tools").click());
    act(() => option("Tools").focus());
    press("ArrowRight");

    expect(onSubmit).not.toHaveBeenCalled();
    expect([...new FormData(form()!).keys()]).toEqual([]);
  });
});
