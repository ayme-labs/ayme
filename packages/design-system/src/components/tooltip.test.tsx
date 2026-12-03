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

  it("leaves an Escape pressed outside its shadow root to the page", () => {
    const pageInput = document.createElement("input");
    const host = document.createElement("div");
    document.body.append(pageInput, host);
    const panel = document.createElement("div");
    host.attachShadow({ mode: "open" }).append(panel);
    render(
      panel,
      <PortalContainerProvider value={panel}>
        {openTooltip()}
      </PortalContainerProvider>
    );
    const cancelled = () => {
      const escape = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      return !pageInput.dispatchEvent(escape);
    };

    expect(cancelled()).toBe(false);
  });

  it("closes on an Escape pressed inside its shadow root, as Radix does", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const panel = document.createElement("div");
    host.attachShadow({ mode: "open" }).append(panel);
    render(
      panel,
      <PortalContainerProvider value={panel}>
        {openTooltip()}
      </PortalContainerProvider>
    );
    const trigger = panel.querySelector('[data-slot="tooltip-trigger"]')!;
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
      composed: true,
    });

    expect(trigger.dispatchEvent(escape)).toBe(false);
  });
});
