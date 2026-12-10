import { afterEach, expect, it, vi } from "vitest";
const { createBrowserPage } = vi.hoisted(() => ({
  createBrowserPage: vi.fn(() => ({})),
}));
vi.mock("@ayme-dev/playwright-lite", () => ({ createPage: createBrowserPage }));
import { createPage } from "./browserPage";

afterEach(() => {
  vi.clearAllMocks();
});

it("does not create a browser Page during import", () => {
  expect(createBrowserPage).not.toHaveBeenCalled();
});
it("bounds actions and element reads by default", () => {
  createPage();
  expect(createBrowserPage).toHaveBeenCalledWith({
    testIdAttribute: undefined,
    actionTimeout: 1_000,
    navigationTimeout: 30_000,
  });
});
it("lets a caller option override the default for that option only", () => {
  createPage({ testIdAttribute: "data-caller", actionTimeout: 5 });
  expect(createBrowserPage).toHaveBeenCalledWith({
    testIdAttribute: "data-caller",
    actionTimeout: 5,
    navigationTimeout: 30_000,
  });
});
it("keeps a caller's zero timeouts", () => {
  createPage({ actionTimeout: 0, navigationTimeout: 0 });
  expect(createBrowserPage).toHaveBeenCalledWith({
    testIdAttribute: undefined,
    actionTimeout: 0,
    navigationTimeout: 0,
  });
});
