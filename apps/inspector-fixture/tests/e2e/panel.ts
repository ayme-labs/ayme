import type { Tab } from "./tab";

// Reads inside the Inspector's shadow root that e2e's locators don't give,
// for both suites. Each knows how to reach the panel and takes what to read
// from its caller: what is in the panel is the caller's to say. They read
// through the hook the Inspector's mount keeps for tests, the closed root on
// its host under `Symbol.for("@ayme-dev/inspector/shadow-root")`
// (`packages/inspector/src/shared/infrastructure/shadowRootHook.ts`), which
// Playwright's `ayme-inspector=` selector engine reads too.

/**
 * The text of every element `selector` matches inside the Inspector, as the
 * DOM has it: e2e's text reads give the rendered text, which collapses
 * whitespace and spaces apart the pieces of a qualified name such as
 * `ListPage.addItem`.
 */
export async function panelTexts(
  tab: Tab,
  selector: string
): Promise<string[]> {
  await tab.front();
  return tab.browser.evaluate((selector: string) => {
    const key = Symbol.for("@ayme-dev/inspector/shadow-root");
    return [...document.querySelectorAll("[data-ayme-inspector-host]")].flatMap(
      (host) => {
        // The dogfood page mounts the Inspector in an open root.
        const root =
          (host as unknown as Record<symbol, ShadowRoot | undefined>)[key] ??
          host.shadowRoot;
        return [...(root?.querySelectorAll(selector) ?? [])].map(
          (match) => match.textContent ?? ""
        );
      }
    );
  }, selector);
}

/**
 * The `names` attributes of every element `selector` matches inside the
 * Inspector, read at once, as `panelTexts` reads their text; null for an
 * attribute an element lacks.
 */
export async function panelAttributes(
  tab: Tab,
  selector: string,
  names: readonly string[]
): Promise<Record<string, string | null>[]> {
  await tab.front();
  return tab.browser.evaluate(
    ({ selector, names }: { selector: string; names: string[] }) => {
      const key = Symbol.for("@ayme-dev/inspector/shadow-root");
      return [
        ...document.querySelectorAll("[data-ayme-inspector-host]"),
      ].flatMap((host) => {
        const root =
          (host as unknown as Record<symbol, ShadowRoot | undefined>)[key] ??
          host.shadowRoot;
        return [...(root?.querySelectorAll(selector) ?? [])].map((match) =>
          Object.fromEntries(
            names.map((name) => [name, match.getAttribute(name)])
          )
        );
      });
    },
    { selector, names: [...names] }
  );
}

/** Computed styles host CSS would change if it leaked in, of one element inside the Inspector. */
export type Look = Record<string, string>;

/** The computed `look` of the first element `selector` matches inside the Inspector, read through its mount's test hook. */
export async function panelLook(
  tab: Tab,
  selector: string,
  properties: readonly string[]
): Promise<Look | null> {
  await tab.front();
  return tab.browser.evaluate(
    ({ selector, properties }: { selector: string; properties: string[] }) => {
      const key = Symbol.for("@ayme-dev/inspector/shadow-root");
      for (const host of document.querySelectorAll(
        "[data-ayme-inspector-host]"
      )) {
        const match = (
          host as unknown as Record<symbol, ShadowRoot | undefined>
        )[key]?.querySelector(selector);
        if (!match) continue;
        const style = getComputedStyle(match);
        return Object.fromEntries(
          properties.map((name) => [name, style.getPropertyValue(name)])
        );
      }
      return null;
    },
    { selector, properties: [...properties] }
  );
}
