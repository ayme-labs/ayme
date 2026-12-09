/**
 * Test support: the Run context a test hands a tool it executes itself, and
 * the calling agent's reads of a Page Object's root, without a runtime
 * session or a WebMCP driver.
 */
import type { Page } from "@playwright/test";
import {
  getPageStateSession,
  lookAtPageStateForDocument,
  pageOfDocument,
} from "../src/page-state/infrastructure";
import { inPage } from "../src/in-page";
import {
  type PageStateSession,
  type Reach,
} from "../src/page-state/application";
import {
  listRegisteredPomTargets,
  getPomDefinitions,
  createPage,
  listRootedToolInstances,
  browserRegistry,
} from "../src/page-objects/infrastructure";
import {
  renderPageObjectTree,
  type PageObjectId,
} from "../src/page-objects/domain";
import { resolveTools, sessionReach } from "../src/runtime";
import type { RunContext } from "../src/runs/application";

/**
 * The page of a Run a test hands none: a tool acting on the page needs one,
 * which in a browser is the document's own page. It is made on first use. A
 * unit test has no browser to make one in, and its locators are stand-ins
 * that answer for themselves: the page then only binds to nothing.
 */
const defaultPage = (): Page => {
  let page: Page | undefined;
  const made = () => {
    try {
      return (page ??= createPage() as Page);
    } catch {
      return (page ??= { exposeFunction: async () => {} } as unknown as Page);
    }
  };
  return new Proxy({} as Page, {
    get: (_, property) => Reflect.get(made(), property),
  });
};

/**
 * The Run context for a tool a test executes itself, outside a runtime
 * session: it acts on `page`, and the child Runs it starts execute the
 * available tool they name at once, unrecorded, on the same page. Its Document is the test's own, none in Node; its Page State Session
 * is `pageStateSession`, else that Document's, read when a tool reaches it.
 * It measures reach with `reach`, else as a session the test handed none
 * would: a unit test, which has no layout, hands `alwaysReaches()`.
 */
export function runContext(
  page: Page = defaultPage(),
  pageStateSession?: PageStateSession,
  reach: Reach = sessionReach()
): RunContext {
  return {
    page,
    pomDefinitions: getPomDefinitions,
    pageObjectTree: async () =>
      renderPageObjectTree(
        (
          await browserRegistry().readPageObjectTree((keep) =>
            (pageStateSession ?? getPageStateSession(globalThis.document)).look(
              { keep }
            )
          )
        ).objects
      ),
    get pageStateSession() {
      return pageStateSession ?? getPageStateSession(globalThis.document);
    },
    reach,
    outlivesFullLoads: false,
    run: async (name, input) => {
      const entry = resolveTools({ peeks: true }).get(name);
      if (!entry?.available) throw new Error(`No available tool "${name}".`);
      return entry.tool.execute(
        input,
        runContext(page, pageStateSession, reach)
      );
    },
  };
}

/** The document's page state, as a look reads it. */
export const lookAtPage = () => lookAtPageStateForDocument(document);

/**
 * The document's Page Object Tree as `page_objects` answers it, where an
 * agent reads each Page Object's id.
 */
export async function pageObjectTree(): Promise<string> {
  return renderPageObjectTree(
    (
      await browserRegistry().readPageObjectTree((keep) =>
        getPageStateSession(document).look({ keep })
      )
    ).objects
  );
}

/** The id of the `index`th Page Object of class `className` in the Page Object Tree. */
export async function idInTree(
  className: string,
  index = 0
): Promise<PageObjectId> {
  const tree = await pageObjectTree();
  const id = [
    ...tree.matchAll(new RegExp(`(?:^|\\s)${className} (po\\d+)`, "g")),
  ][index]?.[1];
  if (!id) throw new Error(`No id found for "${className}" in:\n${tree}`);
  return id as PageObjectId;
}

/** A rooted test caller reads its instance's ref. */
export async function rootRef(label: string): Promise<string> {
  // A look names the root as a capture would, which the probe may not have.
  await lookAtPageStateForDocument(document);
  const root = (await listRegisteredPomTargets()).find(
    (target) => target.path === `${label}.@root`
  );
  const [ref] = root
    ? await inPage(pageOfDocument(document)).currentRefs([root.ref])
    : [];
  if (!ref) throw new Error(`No root ref for ${label}.`);
  return ref;
}

/** A rooted test caller reads its instance's Page Object id. */
export async function rootId(label: string): Promise<PageObjectId> {
  const ref = await rootRef(label);
  // The id a rooted tool of the instance's class lists for that root.
  const id = [...(await listRootedToolInstances()).values()]
    .flat()
    .find((instance) => instance.ref === ref)?.id;
  if (!id) throw new Error(`No Page Object id for ${label}.`);
  return id;
}
