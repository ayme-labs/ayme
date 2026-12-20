import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cdp, userEvent } from "vitest/browser";
// The Playwright provider gives `cdp()` its calls.
import type {} from "@vitest/browser-playwright";
import { createPage } from "@ayme-dev/playwright-lite";

import { renderPart } from "../../../testing/renderPart";
import { Navigator as NavigatorPart } from "../../../testing";
import type { Lens, LensId } from "../domain/lens";
import { Navigator } from "./Navigator";
import type { Selection } from "../domain/selection";

// Component tests: the navigator with fixture lenses, driven by its page
// object on playwright-lite.

const navigator = new NavigatorPart(
  createPage().getByRole("navigation", { name: "Navigator" })
);
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

function lens(id: LensId, label: string, extra: Partial<Lens> = {}): Lens {
  return {
    id,
    label,
    tree: <p>The {label} tree</p>,
    searchEntries: [],
    detail: () => undefined,
    ...extra,
  };
}

const addItem: Selection = { kind: "tool", name: "ListPage.addItem" };

const lenses = [
  lens("page", "Page", {
    control: <button type="button">Page control</button>,
    searchEntries: [
      {
        key: "member:ListPage.addItemButton",
        kind: "Child",
        label: "ListPage.addItemButton",
        description: "ListPage",
        selection: { kind: "member", path: "ListPage.addItemButton" },
      },
    ],
  }),
  lens("model", "Model", {
    searchEntries: [
      {
        key: "model:ListPage",
        kind: "POM",
        label: "ListPage",
        description: "Page object · 1 on page",
        selection: { kind: "model", className: "ListPage" },
      },
    ],
  }),
  lens("tools", "Tools", {
    searchEntries: [
      {
        key: "tool:ListPage.addItem",
        kind: "Action",
        label: "ListPage.addItem",
        description: "Add an item to the list.",
        selection: addItem,
      },
    ],
  }),
];

function renderNavigator({
  onSelect = vi.fn(),
}: { onSelect?: (selection: Selection) => void } = {}) {
  function Harness() {
    const [activeLens, setActiveLens] = useState<LensId>("model");
    return (
      <Navigator
        lenses={lenses}
        activeLens={activeLens}
        onLensChange={setActiveLens}
        onSelect={onSelect}
      />
    );
  }
  unmounts.push(renderPart(<Harness />));
}

it("shows the active lens's tree and switches lenses", async () => {
  renderNavigator();
  await expect
    .poll(() => navigator.root.textContent())
    .toContain("The Model tree");

  await navigator.showLens("Page");

  await expect
    .poll(() => navigator.lens("Page").getAttribute("aria-checked"))
    .toBe("true");
  await expect
    .poll(() => navigator.root.textContent())
    .toContain("The Page tree");
  expect(await navigator.root.textContent()).not.toContain("The Model tree");
});

it("is one Tab stop that enters at the active lens, and moves one lens per arrow press", async () => {
  renderNavigator();
  // Focus inside the panel's shadow root shows on the root, not the document.
  const focused = () =>
    document.activeElement?.shadowRoot?.activeElement?.textContent;
  await navigator.searchBox.focus();

  await userEvent.keyboard("{Tab}");
  expect(focused()).toBe("Model");

  await userEvent.keyboard("{ArrowRight}");
  await expect
    .poll(() => navigator.lens("Tools").getAttribute("aria-checked"))
    .toBe("true");
  expect(focused()).toBe("Tools");
  await expect
    .poll(() => navigator.root.textContent())
    .toContain("The Tools tree");
});

it("outlines the focused lens, and only it, in forced colors", async () => {
  // Forced colors drop the focus ring, a box shadow, but draw outlines.
  const forcedColors = (value: "active" | "none") =>
    cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value }],
    });
  const outline = (name: "Model" | "Tools") =>
    navigator
      .lens(name)
      .evaluate((lens) => getComputedStyle(lens).outlineStyle);
  renderNavigator();
  await navigator.searchBox.focus();

  try {
    await forcedColors("active");
    await userEvent.keyboard("{Tab}");

    expect(await outline("Model")).toBe("solid");
    expect(await outline("Tools")).toBe("none");
  } finally {
    await forcedColors("none");
  }
});

it("searches every lens at once", async () => {
  renderNavigator();

  await navigator.search("add");

  await expect
    .poll(() => navigator.searchResults.allTextContents())
    .toEqual([
      "ChildListPage.addItemButtonListPage",
      "ActionListPage.addItemAdd an item to the list.",
    ]);
});

it("selects a result and shows it in its lens", async () => {
  const onSelect = vi.fn();
  renderNavigator({ onSelect });
  await navigator.search("add an item");

  await navigator.result("ListPage.addItem").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith(addItem);
  await expect
    .poll(() => navigator.lens("Tools").getAttribute("aria-checked"))
    .toBe("true");
  await expect.poll(() => navigator.searchBox.inputValue()).toBe("");
  await expect
    .poll(() => navigator.root.textContent())
    .toContain("The Tools tree");
});

it("says so when nothing matches", async () => {
  renderNavigator();

  await navigator.search("checkout");

  await expect.poll(() => navigator.noResults.isVisible()).toBe(true);
});

it("shows the active lens's control beside search, and no other lens's", async () => {
  renderNavigator();
  const control = navigator.root.getByRole("button", { name: "Page control" });
  await expect
    .poll(() => navigator.root.textContent())
    .toContain("The Model tree");
  expect(await control.count()).toBe(0);

  await navigator.showLens("Page");

  await expect.poll(() => control.count()).toBe(1);
});
