// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PortalContainerProvider } from "@ayme-dev/design-system/lib/portal-container";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";

const roots: Root[] = [];
/** jsdom has none; each call's `this` is the element brought into view. */
const scrollIntoView = vi.fn<Element["scrollIntoView"]>();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom lays nothing out, and Radix's Popover measures its trigger.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
  scrollIntoView.mockClear();
});

const doughs = ["Classic", "Corn", "Cornmeal", "Whole wheat"];

/**
 * Renders a select that keeps its value in state, as callers do, in a panel
 * inside a closed shadow root, as the Inspector mounts it, beside a page.
 */
function renderSelect(initial = "Corn", options = doughs) {
  const onValueChange = vi.fn<(value: string) => void>();
  const page = document.createElement("main");
  const host = document.createElement("div");
  document.body.append(page, host);
  const scope = host.attachShadow({ mode: "closed" });
  const container = document.createElement("div");
  const portal = document.createElement("div");
  const elsewhere = document.createElement("button");
  elsewhere.textContent = "Elsewhere";
  scope.append(container, elsewhere, portal);

  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <PortalContainerProvider value={portal}>
        <Select
          value={value}
          onValueChange={(next) => {
            onValueChange(next);
            setValue(next);
          }}
        >
          <SelectTrigger aria-label="Dough">
            <SelectValue>{value}</SelectValue>
          </SelectTrigger>
          <SelectContent aria-label="Dough">
            {options.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PortalContainerProvider>
    );
  }
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(<Harness />));
  const trigger = scope.querySelector<HTMLElement>('[role="combobox"]')!;
  act(() => trigger.focus());

  return {
    onValueChange,
    page,
    elsewhere,
    trigger,
    list: () => portal.querySelector<HTMLElement>('[role="listbox"]'),
    option: (name: string) =>
      [...portal.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (option) => option.textContent === name
      )!,
    focused: () =>
      scope.activeElement === trigger
        ? "the trigger"
        : scope.activeElement?.textContent,
    click: (element: HTMLElement) => act(() => element.click()),
    /** Presses keys on what has the focus. Returns whether the last was taken. */
    press(...keys: (string | KeyboardEventInit)[]) {
      let taken = false;
      for (const key of keys)
        act(() => {
          taken = !scope.activeElement!.dispatchEvent(
            new KeyboardEvent("keydown", {
              bubbles: true,
              composed: true,
              cancelable: true,
              ...(typeof key === "string" ? { key } : key),
            })
          );
        });
      return taken;
    },
  };
}

describe("Select", () => {
  it("is a combobox that opens a named list in the provided container, on the chosen option", () => {
    const { trigger, list, option, focused, click } = renderSelect();
    expect(trigger.getAttribute("aria-haspopup")).toBe("listbox");
    expect(trigger.textContent).toBe("Corn");
    expect(list()).toBeNull();

    click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(list()?.getAttribute("aria-label")).toBe("Dough");
    expect(option("Corn").getAttribute("aria-selected")).toBe("true");
    expect(option("Classic").getAttribute("aria-selected")).toBe("false");
    // Only the chosen one shows a check, and none is a stop of its own for Tab.
    expect(option("Corn").querySelector("svg")).not.toBeNull();
    expect(option("Classic").querySelector("svg")).toBeNull();
    expect(option("Corn").tabIndex).toBe(-1);
    expect(focused()).toBe("Corn");
  });

  it("brings the chosen option into view once the list has its place", async () => {
    const { option, press } = renderSelect();

    press("ArrowDown");
    await vi.waitFor(() =>
      expect(scrollIntoView.mock.contexts).toContain(option("Corn"))
    );

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("opens on the first option when none is chosen", () => {
    const { press, focused } = renderSelect("");

    expect(press("ArrowDown")).toBe(true);

    expect(focused()).toBe("Classic");
  });

  it("chooses the clicked option, and gives the focus back", () => {
    const { trigger, option, onValueChange, list, focused, click } =
      renderSelect();

    click(trigger);
    click(option("Classic"));

    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("Classic");
    expect(trigger.textContent).toBe("Classic");
    expect(list()).toBeNull();
    expect(focused()).toBe("the trigger");
  });

  it("reports no change when the chosen option is picked again", () => {
    const { trigger, option, onValueChange, list, click } = renderSelect();

    click(trigger);
    click(option("Corn"));

    expect(onValueChange).not.toHaveBeenCalled();
    expect(list()).toBeNull();
  });

  it("moves one option per key, and stops at either end", () => {
    const { press, focused } = renderSelect();

    press("ArrowUp");
    expect(focused()).toBe("Corn");
    expect(press("ArrowDown")).toBe(true);
    expect(focused()).toBe("Cornmeal");
    press("ArrowUp", "ArrowUp");
    expect(focused()).toBe("Classic");
    press("ArrowUp");
    expect(focused()).toBe("Classic");
    press("End");
    expect(focused()).toBe("Whole wheat");
    press("ArrowDown");
    expect(focused()).toBe("Whole wheat");
    press("Home");
    expect(focused()).toBe("Classic");
  });

  it.each(["Enter", " "])("chooses the focused option on %j", (key) => {
    const { press, onValueChange, focused } = renderSelect();

    press("ArrowDown", "ArrowDown");
    expect(press(key)).toBe(true);

    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("Cornmeal");
    expect(focused()).toBe("the trigger");
  });

  it("finds an option by its first letters, from the closed trigger on", () => {
    const { press, focused } = renderSelect();

    press("w");
    expect(focused()).toBe("Whole wheat");
    press("h", "o", "l", "e", " ", "w");
    expect(focused()).toBe("Whole wheat");
  });

  it("narrows with each letter, and starts over after a pause", () => {
    const { press, focused } = renderSelect("");
    const at = vi.spyOn(Event.prototype, "timeStamp", "get");
    const later = (ms: number) => at.mockReturnValue(ms);

    later(5_000);
    press("C");
    later(5_900);
    press("o");
    expect(focused()).toBe("Corn");
    later(6_800);
    press("r", "n", "m");
    expect(focused()).toBe("Cornmeal");
    later(7_800);
    press("w");
    expect(focused()).toBe("Whole wheat");
    at.mockRestore();
  });

  it("goes through the options that start with a letter as it is pressed again", () => {
    const { press, focused } = renderSelect("");

    press("c");
    expect(focused()).toBe("Classic");
    press("c");
    expect(focused()).toBe("Corn");
    press("c", "c");
    expect(focused()).toBe("Classic");
  });

  it("stays on an option that the next letter still fits", () => {
    const { press, focused } = renderSelect();

    press("c");
    expect(focused()).toBe("Cornmeal");
    press("o");

    expect(focused()).toBe("Cornmeal");
  });

  it("chooses nothing on Enter while no option has the focus", () => {
    const { press, list, onValueChange } = renderSelect();

    press("ArrowDown");
    act(() => list()!.focus());
    press("Enter");

    expect(onValueChange).not.toHaveBeenCalled();
    expect(list()).not.toBeNull();
  });

  it("stays where it is when nothing matches", () => {
    const { press, focused } = renderSelect();

    press("ArrowDown", "x");

    expect(focused()).toBe("Corn");
  });

  it("starts a new search each time it opens", () => {
    const { press, focused } = renderSelect();

    press("w", "Enter", "c", "l");
    expect(focused()).toBe("Classic");
    press("Escape", "w");
    expect(focused()).toBe("Whole wheat");
  });

  it("leaves keys with a modifier, and those it has no use for, to the browser", () => {
    const { press, list, focused } = renderSelect();

    for (const modifier of ["altKey", "ctrlKey", "metaKey"])
      expect(press({ key: "w", [modifier]: true })).toBe(false);
    expect(press("F5")).toBe(false);
    expect(list()).toBeNull();

    press("ArrowDown");
    expect(press("F5")).toBe(false);
    expect(focused()).toBe("Corn");
  });

  it("closes on Escape, which goes no further", () => {
    const { press, list, focused, onValueChange } = renderSelect();
    const heard = vi.fn();
    document.addEventListener("keydown", heard);

    press("ArrowDown");
    heard.mockClear();
    press("Escape");

    document.removeEventListener("keydown", heard);
    expect(heard).not.toHaveBeenCalled();
    expect(list()).toBeNull();
    expect(focused()).toBe("the trigger");
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("leaves Tab to the browser, from the trigger, and closes", () => {
    const { press, list, focused, onValueChange } = renderSelect();

    press("ArrowDown", "ArrowDown");

    expect(press("Tab")).toBe(false);
    expect(focused()).toBe("the trigger");
    expect(list()).toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("closes when the focus moves on by itself, as assistive technology moves it", () => {
    const { press, elsewhere, list, focused } = renderSelect();

    press("ArrowDown");
    act(() => elsewhere.focus());

    expect(list()).toBeNull();
    expect(focused()).toBe("Elsewhere");
  });

  it("stays open while the focus is on its trigger, whose press closes it", () => {
    const { trigger, list, click } = renderSelect();

    click(trigger);
    act(() => trigger.focus());
    expect(list()).not.toBeNull();
    click(trigger);

    expect(list()).toBeNull();
  });

  it("takes no focus back from where someone went after it closed", async () => {
    const { press, elsewhere, focused } = renderSelect();

    press("ArrowDown", "Enter");
    act(() => elsewhere.focus());
    // Radix hands the focus over in a task of its own.
    await act(() => new Promise((done) => setTimeout(done, 10)));

    expect(focused()).toBe("Elsewhere");
  });

  it("moves the one highlight with the pointer too", () => {
    const { trigger, option, press, focused, click } = renderSelect();
    click(trigger);

    act(() => {
      option("Classic").dispatchEvent(
        new MouseEvent("pointermove", { bubbles: true })
      );
    });
    expect(focused()).toBe("Classic");
    press("ArrowDown");

    expect(focused()).toBe("Corn");
  });

  it("leaves the page around the panel as it is while open", () => {
    const { page, trigger, list, click } = renderSelect();
    const before = document.documentElement.outerHTML;

    click(trigger);

    expect(list()).not.toBeNull();
    expect(page.getAttribute("aria-hidden")).toBeNull();
    expect(document.body.getAttribute("style")).toBeNull();
    // Radix's focus guards, which nothing sees, are all it adds to the page.
    document
      .querySelectorAll("[data-radix-focus-guard]")
      .forEach((guard) => guard.remove());
    expect(document.documentElement.outerHTML).toBe(before);
  });

  it("says so when a part is used outside a Select", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = createRoot(document.createElement("div"));

    expect(() =>
      act(() => root.render(<SelectItem value="a">A</SelectItem>))
    ).toThrow("A Select's parts go inside a Select.");
    quiet.mockRestore();
  });
});
