// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PortalContainerProvider } from "@ayme-dev/design-system/lib/portal-container";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./tooltip";

const roots: Root[] = [];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // The arrow measures itself; jsdom has no ResizeObserver.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});
afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  document.body.replaceChildren();
});

function render(element: HTMLElement, children: ReactNode) {
  const root = createRoot(element);
  roots.push(root);
  act(() => root.render(children));
}

function openTooltip() {
  return (
    <TooltipProvider>
      <Tooltip open>
        <TooltipTrigger>Theme</TooltipTrigger>
        <TooltipContent>Switch to Dark</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

describe("TooltipContent", () => {
  it("portals into the provided container inside a shadow root", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const panel = document.createElement("div");
    panel.className = "dark";
    host.attachShadow({ mode: "open" }).append(panel);

    render(
      panel,
      <PortalContainerProvider value={panel}>
        {openTooltip()}
      </PortalContainerProvider>
    );

    const content = panel.querySelector('[data-slot="tooltip-content"]');
    expect(content?.textContent).toContain("Switch to Dark");
    expect(content?.closest(".dark")).toBe(panel);
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull();
  });

  it("prefers its own container over the provided one", () => {
    const panel = document.createElement("div");
    const layer = document.createElement("div");
    document.body.append(panel, layer);

    render(
      panel,
      <PortalContainerProvider value={panel}>
        <TooltipProvider>
          <Tooltip open>
            <TooltipTrigger>Theme</TooltipTrigger>
            <TooltipContent container={layer}>Switch to Dark</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </PortalContainerProvider>
    );

    expect(layer.querySelector('[data-slot="tooltip-content"]')).not.toBeNull();
  });

  it("leaves an Escape pressed outside its shadow root to the page, which can still cancel it", () => {
    const pageInput = document.createElement("input");
    const host = document.createElement("div");
    document.body.append(pageInput, host);
    const panel = document.createElement("div");
    host.attachShadow({ mode: "closed" }).append(panel);
    render(
      panel,
      <PortalContainerProvider value={panel}>
        {openTooltip()}
      </PortalContainerProvider>
    );

    expect(cancelled(pageInput)).toBe(false);

    // An autocomplete that consumes the key, and a listener after it.
    let seenAfter: boolean | undefined;
    const consume = (event: Event) => event.preventDefault();
    const after = (event: Event) => (seenAfter = event.defaultPrevented);
    pageInput.addEventListener("keydown", consume);
    document.body.addEventListener("keydown", after);

    // The tooltip is held open, so Radix handles this Escape too.
    expect(cancelled(pageInput)).toBe(true);
    expect(seenAfter).toBe(true);
  });

  it("closes on an Escape pressed inside its shadow root, open or closed, as Radix does", () => {
    for (const mode of ["open", "closed"] as const) {
      const host = document.createElement("div");
      document.body.append(host);
      const panel = document.createElement("div");
      host.attachShadow({ mode }).append(panel);
      render(
        panel,
        <PortalContainerProvider value={panel}>
          {openTooltip()}
        </PortalContainerProvider>
      );
      const trigger = panel.querySelector('[data-slot="tooltip-trigger"]')!;

      expect(cancelled(trigger)).toBe(true);
    }
  });
});

describe("Tooltip", () => {
  it("opens neither from a pointer that rested on it while disabled nor when held open", async () => {
    const panel = document.createElement("div");
    document.body.append(panel);
    const tip = (disabled: boolean, open?: boolean) => (
      <PortalContainerProvider value={panel}>
        <TooltipProvider delayDuration={50}>
          <Tooltip disabled={disabled} {...(open ? { open } : {})}>
            <TooltipTrigger>Row</TooltipTrigger>
            <TooltipContent>Not present</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </PortalContainerProvider>
    );
    const root = createRoot(panel);
    roots.push(root);
    act(() => root.render(tip(true, true)));
    const content = () => panel.querySelector('[data-slot="tooltip-content"]');
    expect(content()).toBeNull();

    act(() => root.render(tip(true)));
    const trigger = panel.querySelector('[data-slot="tooltip-trigger"]')!;
    act(() => {
      trigger.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
    });
    act(() => root.render(tip(false)));
    await act(() => new Promise((resolve) => setTimeout(resolve, 120)));

    expect(content()).toBeNull();
  });

  it("starts open with defaultOpen", () => {
    const panel = document.createElement("div");
    document.body.append(panel);
    render(
      panel,
      <PortalContainerProvider value={panel}>
        <TooltipProvider>
          <Tooltip defaultOpen>
            <TooltipTrigger>Row</TooltipTrigger>
            <TooltipContent>Not present</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </PortalContainerProvider>
    );

    expect(panel.querySelector('[data-slot="tooltip-content"]')).not.toBeNull();
  });

  it("stays closed while disabled, and forgets an open asked for meanwhile", () => {
    const panel = document.createElement("div");
    document.body.append(panel);
    const tip = (disabled: boolean) => (
      <PortalContainerProvider value={panel}>
        <TooltipProvider delayDuration={0}>
          <Tooltip disabled={disabled}>
            <TooltipTrigger>Row</TooltipTrigger>
            <TooltipContent>Not present</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </PortalContainerProvider>
    );
    const root = createRoot(panel);
    roots.push(root);
    act(() => root.render(tip(true)));
    const trigger = panel.querySelector<HTMLElement>(
      '[data-slot="tooltip-trigger"]'
    )!;
    const content = () => panel.querySelector('[data-slot="tooltip-content"]');

    act(() => trigger.focus());
    expect(content()).toBeNull();
    act(() => trigger.blur());
    act(() => root.render(tip(false)));

    expect(content()).toBeNull();
    act(() => trigger.focus());
    expect(content()).not.toBeNull();
  });
});

/** Whether an Escape pressed on `target` ends up cancelled. */
function cancelled(target: Element) {
  const escape = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
    composed: true,
  });
  return !target.dispatchEvent(escape);
}
