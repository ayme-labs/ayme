import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import App from "./App.vue";

enableAutoUnmount(afterEach);

/**
 * `read` once it passes, retried as Vue renders what loaded: as long as a
 * busy CI runner takes to load a lazily imported view, which is longer than
 * `vi.waitFor`'s default second.
 */
const shown = <T>(read: () => T) =>
  vi.waitFor(
    async () => {
      await flushPromises();
      return read();
    },
    { timeout: 10_000 }
  );

describe("The playground's view switch", () => {
  it(
    "shows the Page Object source and tells analytics",
    { timeout: 15_000 },
    async () => {
      window.dataLayer = [];
      onTestFinished(() => {
        delete window.dataLayer;
      });
      // Only the switch is under test, not the demo it shows.
      const wrapper = mount(App, { global: { stubs: { ListDemo: true } } });
      const item = (label: string) =>
        wrapper.findAll("button").find((button) => button.text() === label)!;

      await item("Page Object code").trigger("click");
      // The code view and its highlighter load when it is first shown.
      await shown(() =>
        expect(wrapper.get('[role="tabpanel"]').text()).toContain(
          "export class ListPage {"
        )
      );
      await item("App").trigger("click");

      expect(window.dataLayer).toEqual([
        { event: "playground_view_switch", view: "code" },
        { event: "playground_view_switch", view: "app" },
      ]);
    }
  );
});
