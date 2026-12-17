// The dogfooding Session runs the Inspector's test Page Object, which only a
// test or a dogfooding project does (no app imports test support).
// @boundaries-ignore A relative path, not `@ayme-dev/inspector/testing`: a Session of the `ayme` command loads an installed package's entry without building it, and this entry is TypeScript source.
// eslint-disable-next-line testing-entries/no-restricted-imports
import { Inspector as InspectorPom } from "../../../../../packages/inspector/testing/index";
import type { Page } from "@playwright/test";

/**
 * The Inspector's Page Object as a dogfooding Session runs it on another
 * Session's Inspector window, found with plain CSS: the window's panel sits
 * in a shadow root the dogfooding browser opens, which CSS pierces, so the
 * Session needs no selector engine. It keeps the name, so its tools are
 * `Inspector.*`.
 */
export class Inspector extends InspectorPom {
  constructor(page: Page) {
    super(page, page.locator("[data-ayme-inspector-root]"));
  }
}
