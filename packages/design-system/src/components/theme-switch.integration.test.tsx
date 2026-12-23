// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ThemeSwitch, type ThemePreference } from "./theme-switch";
import { TooltipProvider } from "./tooltip";

let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

it.each<[ThemePreference, string, ThemePreference]>([
  ["system", "Theme: System. Switch to Light.", "light"],
  ["light", "Theme: Light. Switch to Dark.", "dark"],
  ["dark", "Theme: Dark. Switch to System.", "system"],
])(
  "on %s, says so, and moves to the next when pressed",
  (theme, name, next) => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <TooltipProvider>
          <ThemeSwitch theme={theme} onChange={onChange} />
        </TooltipProvider>
      )
    );
    const button = document.querySelector("button")!;

    expect(button.getAttribute("aria-label")).toBe(name);
    act(() => button.click());
    expect(onChange.mock.calls).toEqual([[next]]);
  }
);
