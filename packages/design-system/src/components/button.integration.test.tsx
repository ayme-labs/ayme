// @vitest-environment jsdom
import { act, type FormEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Button } from "./button";

const roots: Root[] = [];

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
});

describe("a Button that is loading", () => {
  it("does nothing when pressed, and keeps its focus, until it is not", () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    const render = (loading: boolean) =>
      act(() =>
        root.render(
          <form onSubmit={onSubmit}>
            <Button loading={loading} disabled={loading} onClick={onClick}>
              Save
            </Button>
          </form>
        )
      );
    render(false);
    const button = container.querySelector("button")!;
    button.focus();

    render(true);
    act(() => button.click());

    expect(button.getAttribute("aria-disabled")).toBe("true");
    // A browser takes the focus from a disabled button; jsdom leaves it there.
    expect(button.disabled).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    render(false);
    act(() => button.click());

    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(onClick).toHaveBeenCalledOnce();
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
