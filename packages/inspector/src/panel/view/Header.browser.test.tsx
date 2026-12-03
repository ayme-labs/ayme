import { afterEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import { renderPart } from "../../../testing/renderPart";
import { InspectorHeader } from "../../../testing";
import { Header } from "./Header";
import type { Layout, ThemePreference } from "../domain/preferences";

// Component tests: the header rendered alone with fixture props, driven by
// its page object on playwright-lite. Each checks what the header shows or
// which callback it calls.

const page = createPage();
const header = new InspectorHeader(
  page.locator("header"),
  page.locator("[data-ayme-inspector-root]")
);
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

function renderHeader({
  theme = "system",
  layout = "float",
  onThemeChange = vi.fn(),
  onLayoutChange = vi.fn(),
  onCollapse = vi.fn(),
}: {
  theme?: ThemePreference;
  layout?: Layout;
  onThemeChange?: (theme: ThemePreference) => void;
  onLayoutChange?: (layout: Layout) => void;
  onCollapse?: () => void;
} = {}) {
  unmounts.push(
    renderPart(
      <Header
        layout={layout}
        theme={theme}
        onThemeChange={onThemeChange}
        onLayoutChange={onLayoutChange}
        onCollapse={onCollapse}
      />
    )
  );
}

it("is titled ayme", async () => {
  renderHeader();

  await expect.poll(() => header.title.textContent()).toBe("ayme");
});

it.each([
  ["system", "Light", "light"],
  ["light", "Dark", "dark"],
  ["dark", "System", "system"],
] as const)(
  "the theme switch moves from %s to %s",
  async (theme, _nextLabel, next) => {
    const onThemeChange = vi.fn();
    renderHeader({ theme, onThemeChange });

    await header.themeSwitch.button.click();

    expect(onThemeChange).toHaveBeenCalledExactlyOnceWith(next);
  }
);

it("shows the theme it's set to", async () => {
  renderHeader({ theme: "dark" });

  await expect.poll(() => header.themeSwitch.current()).toBe("Dark");
});

it.each([
  ["Floating", "float"],
  ["Dock left", "left"],
  ["Dock right", "right"],
  ["Dock to bottom", "bottom"],
] as const)("the layout menu switches to %s", async (choice, layout) => {
  const onLayoutChange = vi.fn();
  renderHeader({
    layout: layout === "float" ? "left" : "float",
    onLayoutChange,
  });

  await header.layoutMenu.choose(choice);

  expect(onLayoutChange).toHaveBeenCalledExactlyOnceWith(layout);
});

it("says what its icon-only buttons do in a tooltip, inside the panel", async () => {
  renderHeader({ theme: "light" });

  await header.themeSwitch.button.hover();

  const tooltip = page
    .locator("[data-ayme-inspector-root]")
    .getByRole("tooltip");
  await expect
    .poll(() => tooltip.textContent())
    .toBe("Theme: Light. Switch to Dark.");
  expect(await header.themeSwitch.button.getAttribute("aria-label")).toBe(
    "Theme: Light. Switch to Dark."
  );
  expect(await header.themeSwitch.button.getAttribute("title")).toBeNull();
});

it("leaves an Escape pressed in the page to the page while one of its tooltips shows", async () => {
  renderHeader();
  const pageInput = document.createElement("input");
  pageInput.setAttribute("aria-label", "Page search");
  document.body.append(pageInput);
  unmounts.push(() => pageInput.remove());
  let cancelled: boolean | undefined;
  pageInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancelled = event.defaultPrevented;
  });
  await header.themeSwitch.button.hover();
  await expect
    .poll(() =>
      page.locator("[data-ayme-inspector-root]").getByRole("tooltip").count()
    )
    .toBe(1);

  await page.getByLabel("Page search").press("Escape");

  expect(cancelled).toBe(false);
});

it("shows the layout the panel is in", async () => {
  renderHeader({ layout: "bottom" });

  await expect.poll(() => header.layoutMenu.current()).toBe("Dock to bottom");
});

it("collapses the panel", async () => {
  const onCollapse = vi.fn();
  renderHeader({ onCollapse });

  await header.collapse();

  expect(onCollapse).toHaveBeenCalledOnce();
});

it("has no layout menu and no collapse in a window of its own, which it fills", async () => {
  unmounts.push(
    renderPart(
      <Header layout="bottom" theme="system" onThemeChange={vi.fn()} />
    )
  );

  await expect.poll(() => header.title.textContent()).toBe("ayme");
  await expect(header.themeSwitch.button.isVisible()).resolves.toBe(true);
  await expect(header.layoutMenu.trigger.count()).resolves.toBe(0);
  await expect(
    page.getByRole("button", { name: "Collapse inspector" }).count()
  ).resolves.toBe(0);
});
