import { createPage } from "@ayme-dev/playwright-lite";
import { afterEach, beforeEach, expect, it } from "vitest";

import { watchActivity } from "./activity";

// Playwright's highlight adds an overlay host under <html> and moves boxes in
// it. That is no activity of the page: a settle wait must not be extended by it.

const page = createPage();
const button = page.getByRole("button", { name: "Save" });
const style = { outline: "2px dashed #d9a441" };
let stop: (() => void) | undefined;

beforeEach(() => {
  document.body.insertAdjacentHTML(
    "beforeend",
    '<main id="host"><button>Save</button></main>'
  );
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  await page.hideHighlight();
  document.querySelector("#host")?.remove();
});

const quiet = () => new Promise((resolve) => setTimeout(resolve, 300));

it("a highlight's overlay is no page activity", async () => {
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));

  await button.highlight({ style });
  await quiet();
  await page.hideHighlight();
  await quiet();

  expect(activity).toBe(0);
});

it("a change of the app still is", async () => {
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));

  await button.highlight({ style });
  document.querySelector("#host")!.append(document.createElement("p"));
  await quiet();

  expect(activity).toBeGreaterThan(0);
});

// A page that renders inside an open shadow root changes there, out of the
// document's own subtree.

const shadowHost = (mode: ShadowRootMode) => {
  const host = document.createElement("section");
  host.attachShadow({ mode }).append(document.createElement("p"));
  return host;
};

it("a change inside an open shadow root there at install is activity", async () => {
  const host = shadowHost("open");
  document.querySelector("#host")!.append(host);
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));

  host.shadowRoot!.append(document.createElement("p"));
  await quiet();

  expect(activity).toBeGreaterThan(0);
});

it("a change inside the open shadow root of a host added later is activity", async () => {
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));
  const host = shadowHost("open");
  document.querySelector("#host")!.append(host);
  await quiet();
  activity = 0;

  host.shadowRoot!.append(document.createElement("p"));
  await quiet();

  expect(activity).toBeGreaterThan(0);
});

it("a change inside an open shadow root attached later is activity", async () => {
  const host = document.createElement("section");
  document.querySelector("#host")!.append(host);
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));

  host.attachShadow({ mode: "open" }).append(document.createElement("p"));
  await quiet();

  expect(activity).toBeGreaterThan(0);
});

it("a change inside a closed shadow root is not", async () => {
  const host = document.createElement("section");
  const root = host.attachShadow({ mode: "closed" });
  document.querySelector("#host")!.append(host);
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));

  root.append(document.createElement("p"));
  await quiet();

  expect(activity).toBe(0);
});

it("a change inside the open shadow root of a host that left the page is not", async () => {
  const host = shadowHost("open");
  document.querySelector("#host")!.append(host);
  let activity = 0;
  stop = watchActivity(document).subscribe(() => (activity += 1));
  host.remove();
  await quiet();
  activity = 0;

  host.shadowRoot!.append(document.createElement("p"));
  await quiet();

  expect(activity).toBe(0);
});
