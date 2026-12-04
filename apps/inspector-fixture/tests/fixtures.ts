import {
  expect,
  test as base,
  selectors,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  executePublishedTool,
  publishedToolNames,
  publishedToolSchema,
  recordPublishedTools,
} from "@ayme-dev/webmcp/testing";
import {
  Inspector,
  registerInspectorSelectors,
} from "@ayme-dev/inspector/testing";

import { ListPage } from "#pom/ListPage";

import { toolAnswer, type Agent } from "./agent";
import { settledPillName } from "./settledPill";

export { expect } from "@playwright/test";
export { callAsAgent, INSPECTOR, type Agent } from "./agent";

/**
 * Playwright draws the Inspector's highlights in an overlay under `<html>`
 * whose shadow root is closed. Opens it, before the page's scripts run, so
 * `outline` can read the boxes.
 */
const openHighlightOverlay = () => {
  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    return attachShadow.call(
      this,
      this.localName === "x-pw-glass" ? { ...init, mode: "open" } : init
    );
  };
};

/**
 * How the page outlines `element` now, by the highlight Playwright draws over
 * it: "dashed" hovered, "solid" selected, else "none". The page's own
 * elements carry no mark for it.
 */
export function outline(element: Locator) {
  return () =>
    element.evaluate((target) => {
      const rect = target.getBoundingClientRect();
      const boxes = [...document.querySelectorAll("x-pw-glass")].flatMap(
        (glass) => [
          ...(glass.shadowRoot?.querySelectorAll("x-pw-highlight") ?? []),
        ]
      ) as HTMLElement[];
      const near = (a: number, b: number) => Math.abs(a - b) < 1;
      const box = boxes.find((candidate) => {
        const at = candidate.getBoundingClientRect();
        return (
          candidate.style.display === "block" &&
          near(at.x, rect.x) &&
          near(at.y, rect.y) &&
          near(at.width, rect.width) &&
          near(at.height, rect.height)
        );
      });
      return box ? box.style.outlineStyle : "none";
    });
}

/**
 * Waits until what the panel shows on its own after the page opens has shown,
 * so every test starts after it: a step that runs while it changes sees the
 * panel change under it, and a goal recorded then does not replay once it
 * changed first. Two things change:
 * - The page's Page Objects reach the panel: the Page lens, which every
 *   test opens on, lists only "Page /" until the registry arrives, and the
 *   registry's arrival is what starts the panel's first look at the page
 *   (packages/inspector/src/shared/infrastructure/usePageLook.ts). Every
 *   fixture page registers a Page Object, so a second row is the sign: the
 *   registry arrived, while the look it started may still be in flight. A
 *   reload keeps the tree the panel was left on; Page Structure's rows come
 *   from that look, so there a second row means the look has finished.
 * - WebMCP publication stops waiting for a driver, after 2 s without one
 *   (packages/webmcp/src/publication.ts), and the Connections pill's name
 *   then shows the state publication settled in.
 */
async function settledStart(page: Page, inspector: Inspector) {
  await expect
    .poll(() =>
      inspector.panel
        .getByRole("tree", { name: /^Page (objects|structure)$/ })
        .getByRole("treeitem")
        .count()
    )
    .toBeGreaterThan(1);
  const publication = () =>
    page.evaluate(() => window.fixtureAyme!.webMCP.publicationStatus.state);
  await expect.poll(publication).not.toBe("waiting");
  await expect(inspector.header.connections.pill).toHaveAccessibleName(
    settledPillName(await publication())
  );
}

/**
 * A fixture page: the list app with its Page Object, the runtime and the
 * Inspector. "/models.html" has other Page Objects; "/unpublished.html" is
 * the list app with WebMCP publication off; "/late.html" mounts the Inspector
 * in demo mode after the runtime started; "/session.html" mounts it through
 * the session's `inspector` option, in demo mode with "?demo"; "/dogfood.html"
 * mounts it for dogfooding, with the Inspector's own Page Object registered.
 */
export type FixturePage =
  | "/"
  | "/react.html"
  | "/models.html"
  | "/unpublished.html"
  | "/late.html"
  | "/session.html"
  | "/session.html?demo"
  | "/dogfood.html";

/** An agent that calls the tools `page` publishes through WebMCP. */
export function webMcpAgent(page: Page): Agent {
  return {
    toolNames: () => publishedToolNames(page),
    tool: (name) => publishedToolSchema(page, name),
    async call(name, input = {}) {
      return toolAnswer(await executePublishedTool(page, name, input));
    },
  };
}

/**
 * Opens a fixture page and fails with its own message, before any test
 * assertion, when the page's script broke or the runtime never listed its
 * tools. With `agent`, it also waits until the page publishes its tools.
 * Either way the test starts as `settledStart` says.
 */
export async function openFixture(
  page: Page,
  path: FixturePage,
  { reload = false, agent }: { reload?: boolean; agent?: Agent } = {}
) {
  await page.addInitScript(openHighlightOverlay);
  const pageErrors: string[] = [];
  const onPageError = (error: Error) => pageErrors.push(error.message);
  page.on("pageerror", onPageError);
  if (reload) await page.reload();
  else await page.goto(path);

  const root = page.locator("html");
  try {
    await root.and(page.locator("[data-fixture]")).waitFor({ timeout: 10_000 });
  } catch {
    throw new Error(
      `The fixture page ${path} never ran its script. ${pageErrors.join("; ")}`
    );
  }
  if ((await root.getAttribute("data-fixture")) !== "ready")
    throw new Error(
      `The fixture page ${path} failed to start: ${await root.getAttribute("data-fixture-error")}`
    );

  // The first page of a cold CI container has listed its tools just after a
  // 10 s wait gave up, so the runtime gets longer than the script did.
  try {
    await page.waitForFunction(
      () => (window.fixtureAyme?.tools.list().length ?? 0) > 0,
      undefined,
      { timeout: 30_000 }
    );
  } catch {
    throw new Error(`The ayme runtime of ${path} never listed its tools.`);
  }
  if (agent)
    await expect.poll(() => agent.toolNames()).toContain("page_objects");

  page.off("pageerror", onPageError);
  const inspector = new Inspector(page);
  await settledStart(page, inspector);
  return { inspector, listPage: new ListPage(page) };
}

export const test = base.extend<
  {
    fixturePath: FixturePage;
    connected: boolean;
    agent: Agent | undefined;
    opened: Awaited<ReturnType<typeof openFixture>>;
    inspector: Inspector;
    listPage: ListPage;
  },
  { inspectorSelectors: void }
>({
  // The mounted Inspector lives in a closed shadow root; this engine is how
  // the page objects reach it on Playwright. Registered before any page.
  inspectorSelectors: [
    // Playwright reads a fixture's dependencies from this pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await registerInspectorSelectors(selectors);
      await use();
    },
    { scope: "worker", auto: true },
  ],
  fixturePath: ["/", { option: true }],
  // Whether an agent in the browser reaches the page through WebMCP, which
  // the tests then call its Page Object Tools through, as an agent does.
  connected: [false, { option: true }],
  agent: async ({ page, context, connected }, use) => {
    if (!connected) return use(undefined);
    await recordPublishedTools(context);
    await use(webMcpAgent(page));
  },
  opened: async ({ page, fixturePath, agent }, use) => {
    await use(await openFixture(page, fixturePath, { agent }));
  },
  inspector: async ({ opened }, use) => {
    await use(opened.inspector);
  },
  listPage: async ({ opened }, use) => {
    await use(opened.listPage);
  },
});
