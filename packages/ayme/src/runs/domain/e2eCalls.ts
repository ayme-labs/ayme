// What the calls of e2e's Locator, screen, keyboard and mouse that
// Playwright's lack do to the page, for the same readers as Playwright's own
// (`playwrightCalls.ts`). Kept by hand from the docs of e2e 0.27: ayme does
// not build against e2e, so no typecheck tells when one is added.
import type { CallKind, CallSubject } from "./playwrightCalls";

export const e2eCalls: Record<
  CallSubject,
  Readonly<Record<string, CallKind>>
> = {
  locator: {
    doubleTap: "point",
    getByDisplayValue: "none",
    longPress: "point",
    scrollIntoView: "none",
    scrollTo: "none",
    scrollUntilVisible: "none",
    secondaryTap: "point",
    swipe: "point",
  },
  page: {
    activate: "none",
    back: "navigate",
    debug: "none",
    doubleTapAt: "input",
    forward: "navigate",
    getByDisplayValue: "none",
    isActive: "none",
    navigate: "navigate",
    scrollTo: "none",
    scrollUntilVisible: "none",
    startRecording: "none",
    stopRecording: "none",
    swipe: "input",
    tapAt: "input",
    tree: "none",
  },
  keyboard: {},
  mouse: {},
};

/** Those of them that answer at once, which no Host may hold. */
export const e2eAtOnce: ReadonlySet<string> = new Set(["getByDisplayValue"]);
