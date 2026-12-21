import { afterEach, expect, it } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import type { InspectorContract } from "@ayme-dev/ayme/inspector";

import { renderInspector } from "./renderInspector";
import { replaceInspectorTransport } from "../shared/infrastructure";
import { ThemeSwitch } from "../../testing";

// Component tests: the Inspector's own window over a transport the test
// drives: what it says while its Session has told it of no Tab, where it
// puts Runs, and its theme.

const page = createPage();
const hint = page.getByText(
  "This Session has no Tab open. Once a tab is open in its browser, the Inspector shows it."
);
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

/** A transport that never answers, as a Session without a Tab does not. */
function silentTransport(): InspectorContract {
  const never = () => new Promise<never>(() => {});
  return {
    getState: never,
    subscribe: () => () => {},
    runTool: never,
    highlight: never,
    look: never,
    pomDefinitionText: never,
  };
}

function render(windowed: boolean, external: boolean) {
  replaceInspectorTransport(silentTransport(), { external });
  const host = document.createElement("div");
  document.body.append(host);
  const unmount = renderInspector(host.attachShadow({ mode: "open" }), {
    windowed,
  });
  unmounts.push(() => {
    unmount();
    host.remove();
  });
}

it("tells a Session's window, before it heard of a Tab, that the Session has none yet", async () => {
  render(true, true);

  await expect.poll(() => hint.isVisible()).toBe(true);
  // With no page, nothing to switch to: no switch.
  expect(await page.getByRole("button", { name: /^View: / }).count()).toBe(0);
});

it("says nothing in the inline panel", async () => {
  render(false, false);

  const navigator = page.getByRole("navigation", { name: "Navigator" });
  await expect.poll(() => navigator.count()).toBe(1);
  expect(await hint.count()).toBe(0);
});

it("puts Runs below the navigator and the detail in a Session's window, at 45% of the room under the header", async () => {
  render(true, true);
  const box = async (name: string) => {
    const found = await page.getByRole("region", { name }).boundingBox();
    if (!found) throw new Error(`${name} is not visible.`);
    return found;
  };

  const runs = await box("Runs");
  const detail = await box("Selected");
  expect(runs.y).toBe(detail.y + detail.height);
  expect(runs.height).toBeCloseTo(0.45 * (runs.y + runs.height - detail.y), 0);
});

it("takes the theme chosen in a Session's window's header", async () => {
  render(true, true);
  const theme = new ThemeSwitch(
    page.getByRole("complementary", { name: "ayme" })
  );

  await theme.choose("Dark");

  expect(await theme.current()).toBe("Dark");
});
