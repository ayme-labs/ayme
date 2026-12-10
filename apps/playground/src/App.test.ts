import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import App from "./App.vue";

enableAutoUnmount(afterEach);

describe("The playground's view switch", () => {
  it("shows the Page Object source and tells analytics", async () => {
    window.dataLayer = [];
    onTestFinished(() => {
      delete window.dataLayer;
    });
    // Only the switch is under test, not the demo it shows.
    const wrapper = mount(App, { global: { stubs: { ListDemo: true } } });
    const item = (label: string) =>
      wrapper.findAll("button").find((button) => button.text() === label)!;

    await item("Page Object code").trigger("click");
    await vi.waitFor(async () => {
      await flushPromises();
      expect(wrapper.get('[role="tabpanel"]').text()).toContain(
        "export class ListPage extends AppPage"
      );
    });
    await item("App").trigger("click");

    expect(window.dataLayer).toEqual([
      { event: "playground_view_switch", view: "code" },
      { event: "playground_view_switch", view: "app" },
    ]);
  });
});
