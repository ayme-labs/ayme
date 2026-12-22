// The internal entry (ADR-0049) keeps only what compiled Page Object Models,
// the hosted playground, the Inspector's tests and the Session of the `ayme`
// command use: the compiled Page Object registration and manifest the compiler
// writes and the runtime reads (both ship together, so it is no public
// contract), and the registration of one build, which the Session gives each
// bundle it loads so a rebuild's classes reach only each other, with the
// actions of a loaded bundle that return a class it does not reach, for which
// the Session refuses the build. The Inspector
// does not come through here: it reads ./inspector. Its tests do, for the
// runtime side of the Inspector contract they stand a session in with, which
// must be the built one the Inspector under test talks to. The playground hosts
// a Node Host over a Playwright Lite page of its own document and serves its
// Inspector port to the panel. The Session of the `ayme` command runs a
// project's Page Objects through here: it creates a Node Host for each Tab on
// the Playwright that drives its browser, all of them taking their Page Object
// Ids from one source, and reads a Run's short answer and a listing, each in
// the Tab's turn, serves each Tab's Inspector contract to its Inspector window,
// and replaces a Tab's Page Objects with a rebuild of them, asking which of its
// tools take a Page Object Id and reading them on the page before a Run from
// that window. `inPage` reaches the in-page module of a page's document,
// which a host in the page and a Node Host on it share.
export {
  buildRegistration,
  createPageObjectIdSource,
  registerCompiledPom,
  unreachedReturns,
} from "./page-objects/application";
export type {
  PageObjectConstructor,
  RegisterCompiledPom,
} from "./page-objects/application";
// The compiled Page Object manifest's types, as the compiler derives it.
export type {
  NamedToolParameter,
  PomComponentManifest,
  PomManifest,
  PomMemberAccess,
  PomMemberManifest,
  ToolManifest,
  ToolParameter,
} from "./shared";
export { inPage } from "./in-page";
export { createHighlights, createInspectorContract } from "./runtime";
export type {
  Highlightable,
  InspectorContractPorts,
  InspectorSession,
} from "./runtime";
export {
  createNodeHost,
  inspectorPortOf,
  observePageObjects,
  pageObjectCallerOf,
  pageObjectToolTakesId,
  replacePageObjects,
} from "./runtime";
export type { InspectorPort } from "./runtime";
