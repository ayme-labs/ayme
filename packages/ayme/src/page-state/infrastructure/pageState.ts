// Runtime, not publication: the Page State Session imports nothing from the
// publication side (`webMcp.ts`, tool schema rendering, anything touching
// `document.modelContext`); the publication side calls in, never the reverse.
//
// The browser runtime's door to its document's page-state stores, which
// `pageStates.ts` keys by Page: the browser's Page is its own Playwright Lite
// page of the document (`browserInPage.ts`). The functions other slices reach
// a document's Page State Session through take the document.

import type { SessionFilter } from "../../shared";
import type { PageStateSession } from "../application/pageStateSession";
import {
  bindDocument,
  beginDocumentAction,
  captureDocument,
  forgetInDocument,
  matchInDocument,
  pageOfDocument,
} from "./browserInPage";
import type { PageStateLook } from "../domain/structuralPageState";
import {
  configurePageStateIgnoreOf,
  pageStateOf,
  providePageObjectProbeOf,
  type PageStateHost,
} from "./pageStates";

const browserHosts = new WeakMap<Document, PageStateHost>();

/** The browser runtime's host of `currentDocument`: its module, over its Playwright Lite page. */
function browserHost(currentDocument: Document): PageStateHost {
  let host = browserHosts.get(currentDocument);
  if (!host)
    browserHosts.set(
      currentDocument,
      (host = {
        bind: () => bindDocument(currentDocument),
        capture: (inputs, keep) =>
          captureDocument(currentDocument, inputs, keep),
        begin: () => beginDocumentAction(currentDocument),
        match: (locator, key) => matchInDocument(currentDocument, locator, key),
        forget: (keys) => forgetInDocument(currentDocument, keys),
      })
    );
  return host;
}

/** The page-state store of `currentDocument`, keyed by its Playwright Lite page. */
function storeOf(currentDocument: Document) {
  return pageStateOf(
    pageOfDocument(currentDocument),
    browserHost(currentDocument)
  );
}

/** The browser runtime's Page State Session and captures of its document. */
export function browserPageState() {
  return storeOf(document);
}

/**
 * Package-internal: what captures wait for before they read the page, set
 * while the registry observes it. Unset, a capture waits for none.
 */
export function providePageObjectProbe(
  probe: (() => Promise<void>) | undefined
): void {
  providePageObjectProbeOf(pageOfDocument(document), probe);
}

/** Package-internal: set while a runtime session is active, as the session registered it. */
export function configurePageStateIgnore(
  ignore: SessionFilter | undefined
): void {
  configurePageStateIgnoreOf(pageOfDocument(document), ignore);
}

/**
 * Capture `currentDocument`'s page state, for a reader such as the
 * Inspector. The page is read once `ready` resolves.
 */
export async function lookAtPageStateForDocument(
  currentDocument: Document,
  ready?: () => Promise<void>
): Promise<PageStateLook> {
  return storeOf(currentDocument).look(ready);
}

/**
 * Package-internal: the document's Page State Session, created on first use:
 * what a Run hands the tools it runs.
 */
export function getPageStateSession(
  currentDocument: Document
): PageStateSession {
  return storeOf(currentDocument).session;
}
