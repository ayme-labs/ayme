/**
 * Test support: a Node Host over real Chromium, as a Session starts one. The
 * test writes the page, registers its Page Objects through the host's
 * `pageObjects` option with the manifests a compiled Page Object carries, and
 * gets back the started engine at the internal entry, the Session's front
 * door. One browser per test file; each test's pages and hosts end with it.
 * It imports source, not `dist` as `playwright.runtime.test.ts` does, so the
 * fast lane's coverage and Stryker reach the code these tests run.
 */
import { chromium, selectors, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, expect, onTestFinished, vi } from "vitest";

import {
  createNodeHost,
  inPage,
  inspectorPortOf,
  pageObjectCallerOf,
  registerCompiledPom,
  type PageObjectConstructor,
  type PomManifest,
} from "../src/internal";
import type { ElementFilter, InspectorLook, ToolManifest } from "../src/shared";

let browser: Browser | undefined;

/** Launches Chromium for this test file and closes it after its last test. */
export function useChromium(): void {
  // A test of a file that calls this drives a real Chromium beside the CI job's other suites, which can hold it past the default 5 s.
  vi.setConfig({ testTimeout: 15_000 });
  beforeAll(async () => {
    browser = await chromium.launch();
  }, 120_000);
  afterAll(async () => {
    await browser?.close();
    browser = undefined;
  });
}

/** The origin `pageShowing` serves a page from when the test needs a URL. */
export const testOrigin = "http://ayme.test";

/**
 * A page of a context of its own showing `body`, closed when the test ends.
 * With `url`, the page is served from `url` on {@link testOrigin}, for a test
 * that needs a URL of its own (history, URL predicates); every other address
 * there answers 204.
 */
export async function pageShowing(
  body: string,
  { url }: { url?: string } = {}
): Promise<Page> {
  if (!browser) throw new Error("Call useChromium() in the test file.");
  const page = await browser.newPage();
  onTestFinished(async () => {
    // A Node Host starts exposing its in-page binding as it starts and
    // returns before that ends; Playwright throws an uncaught error when a
    // page closes while a function is being exposed on it (#1708,
    // https://github.com/ayme-labs/ayme/issues/1708). Binding through the
    // same in-page host waits for that exposure before the page closes.
    await inPage(page)
      .bound()
      .catch(() => {});
    await page.context().close();
  });
  const html = `<!doctype html><title>ayme</title>${body}`;
  if (url === undefined) {
    await page.setContent(html);
    return page;
  }
  const address = new URL(url, testOrigin).href;
  await page.route(`${testOrigin}/**`, (route) =>
    route.request().url() === address
      ? route.fulfill({ contentType: "text/html", body: html })
      : route.fulfill({ status: 204 })
  );
  await page.goto(address);
  return page;
}

/**
 * `Model` registered with the manifest the compiler writes for it: a Page
 * Object class, or a component class whatever its constructor takes.
 */
export function compiled<
  Model extends abstract new (...args: never[]) => object,
>(Model: Model, manifest: PomManifest): Model {
  registerCompiledPom(Model, manifest);
  return Model;
}

/** A started Node Host over `page`, stopped when the test ends. */
export async function hostOn(
  page: Page,
  pageObjects: readonly PageObjectConstructor[],
  options: { ignore?: ElementFilter } = {}
) {
  const ayme = createNodeHost({ page, pageObjects, ...options }, selectors);
  onTestFinished(await ayme.start());
  return ayme;
}

export type NodeHost = Awaited<ReturnType<typeof hostOn>>;

/** The Page Object Tree an agent reads: `page_objects`' answer. */
export async function pageObjectTree(ayme: NodeHost): Promise<string> {
  return String(await ayme.tools.run("page_objects", {}));
}

/** The Session's caller of `ayme`'s Page Object Tools, named `by`. */
export const callerOf = (ayme: NodeHost, by = "ayme-command") =>
  pageObjectCallerOf(ayme, by);

/** The id of the `index`th Page Object of class `className` in `ayme`'s Page Object Tree. */
export async function idInTree(ayme: NodeHost, className: string, index = 0) {
  const tree = await pageObjectTree(ayme);
  const id = [
    ...tree.matchAll(new RegExp(`(?:^|\\s)${className} (po\\d+)`, "g")),
  ][index]?.[1];
  if (!id) throw new Error(`No id found for "${className}" in:\n${tree}`);
  return id;
}

/**
 * An agent's call of `name` as a Session makes it, through the Session's
 * caller: a Page Object Tool by its run, which reads the page first;
 * `page_objects` as the caller's listing reads the Page Object Tree.
 */
export const agentCall = async (
  ayme: NodeHost,
  name: string,
  input: unknown,
  by = "ayme-command"
): Promise<unknown> =>
  name === "page_objects"
    ? (await callerOf(ayme, by).listing()).pageObjectTree
    : callerOf(ayme, by).run(name, input);

/** Asserts that `ayme`'s last observation lists the tool `name` available. */
export function expectAvailable(ayme: NodeHost, name: string): void {
  expect(ayme.tools.list().find((tool) => tool.name === name)).toMatchObject({
    available: true,
  });
}

/**
 * The Page Object Id of the instance rooted at the target `label`'s root
 * (`${label}.@root`), as the rooted tool `tool`, or any, lists it.
 */
export async function rootId(ayme: NodeHost, label: string, tool?: string) {
  const { targets, rootedInstances } = (await lookAtPage(ayme)).look;
  const ref = targets.find(({ path }) => path === `${label}.@root`)?.ref;
  const listed =
    tool === undefined
      ? Object.values(rootedInstances).flat()
      : (rootedInstances[tool] ?? []);
  const id = listed.find(
    (instance) => ref !== undefined && instance.ref === ref
  )?.id;
  if (!id) throw new Error(`No Page Object id for ${label}.`);
  return id;
}

/** The names of `ayme`'s Page Object Tools as listed now, or of its available ones. */
export const pageObjectToolNames = (
  ayme: NodeHost,
  { available = false }: { available?: boolean } = {}
) =>
  ayme.tools
    .list()
    .filter(
      (tool) => tool.group === "pageObject" && (!available || tool.available)
    )
    .map((tool) => tool.name);

/**
 * What `ayme`'s Inspector sees of the page: its look, and each Page Object
 * with a root it shows, as `<ref> <class>: <label>`.
 */
export async function lookAtPage(ayme: NodeHost) {
  const look = (await inspectorPortOf(ayme).request(
    "look",
    undefined
  )) as InspectorLook;
  const labels = new Map(
    look.projected.roots.flatMap((node) =>
      typeof node === "string" ? [] : [[node.ref as string, node.name]]
    )
  );
  const shown = Object.entries(look.rootedInstances).flatMap(
    ([tool, instances]) =>
      instances.flatMap(({ ref }) =>
        ref === undefined
          ? []
          : [`${ref} ${tool.split(".")[0]}: ${labels.get(ref)}`]
      )
  );
  return { look, text: [...new Set(shown)].join("\n") };
}

/** A compiled action that takes no arguments: `methodName`'s last segment, listed as `toolName`. */
export const action = (
  methodName: string,
  toolName = methodName
): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [],
});
