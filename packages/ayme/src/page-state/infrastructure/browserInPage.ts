// The browser runtime as a host of its document's in-page module: the
// Playwright Lite page through which it installs the module, captures and
// runs its actions.
import { createPage } from "@ayme-dev/playwright-lite";
import type { Locator, Page } from "@playwright/test";
import { inPage, type ElementInputs, type InPage } from "../../in-page";
import type { Capture } from "../../shared";
import type { PageAction } from "../application/pageStateSession";

const browserPages = new WeakMap<Document, Page>();

/** The Playwright Lite page of `currentDocument`, created on first use. */
function browserPageOf(currentDocument: Document): Page {
  let page = browserPages.get(currentDocument);
  if (!page) browserPages.set(currentDocument, (page = createPage()));
  return page;
}

/** The in-page module of `currentDocument`, as the browser runtime hosts it. */
export function browserInPage(currentDocument: Document = document): InPage {
  return inPage(browserPageOf(currentDocument));
}

/**
 * The Playwright Lite page that hosts `currentDocument`'s module: the Page the
 * runtime highlights through for the Inspector contract, and Demo
 * Mode's click cue reads geometry through.
 */
export function pageOfDocument(currentDocument: Document): Page {
  return browserPageOf(currentDocument);
}

/**
 * Installs `currentDocument`'s in-page module, or binds to the one there.
 * Every capture binds too, and reports what fails here.
 */
export function bindDocument(currentDocument: Document): void {
  void Promise.resolve()
    .then(() => inPage(browserPageOf(currentDocument)).bound())
    .catch(() => {});
}

/** A capture of `currentDocument` through its module, with these roots and exclusions. */
export async function captureDocument(
  currentDocument: Document,
  inputs: ElementInputs,
  keep?: readonly string[]
): Promise<Capture> {
  return inPage(browserPageOf(currentDocument)).capture({
    elements: inputs,
    ...(keep ? { keep } : {}),
  });
}

/**
 * Hands `currentDocument`'s module the elements `locator` matches now, under
 * `key`, for the browser runtime's captures.
 */
export function matchInDocument(
  currentDocument: Document,
  locator: Locator,
  key: string
): Promise<void> {
  return inPage(browserPageOf(currentDocument)).match(locator, key);
}

/** Has `currentDocument`'s module drop the matches the browser runtime handed under `keys`. */
export async function forgetInDocument(
  currentDocument: Document,
  keys: readonly string[]
): Promise<void> {
  await inPage(browserPageOf(currentDocument)).forget(keys);
}

/** Begins an action on `currentDocument` through its module. */
export function beginDocumentAction(
  currentDocument: Document
): Promise<PageAction> {
  return inPage(browserPageOf(currentDocument)).begin();
}
