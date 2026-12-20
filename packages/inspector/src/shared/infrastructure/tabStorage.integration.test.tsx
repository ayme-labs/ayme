import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { useTabState } from "./tabStorage";

// Integration tests: state kept in the tab's storage, over jsdom's sessionStorage.

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

it("writes the stored value once, not on every render, when it keeps its value", () => {
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  function Probe({ render }: { render: number }) {
    const [value] = useTabState("key", (stored) => stored ?? "kept");
    return <span data-render={render}>{String(value)}</span>;
  }
  const root = createRoot(document.createElement("div"));

  for (const render of [1, 2, 3])
    act(() => root.render(<Probe render={render} />));
  act(() => root.unmount());

  expect(setItem.mock.calls).toEqual([["key", '"kept"']]);
});
