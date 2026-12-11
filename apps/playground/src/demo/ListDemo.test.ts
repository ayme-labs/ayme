import { DOMWrapper, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import ListDemo from "./ListDemo.vue";

describe("The demo list app", () => {
  it("adds, renames, and archives list items", async () => {
    // The archive dialog is portalled to <body>, so the component is attached
    // to the document and the dialog is queried from there.
    const wrapper = mount(ListDemo, { attachTo: document.body });
    const document_ = new DOMWrapper(document.body);

    await wrapper.get("#new-item").setValue("Write the release notes");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.text()).toContain("Write the release notes");

    await wrapper.get('[data-action="rename"]').trigger("click");
    await wrapper
      .get('[aria-label="Item name"]')
      .setValue("Prepare the launch notes");
    await wrapper.get('[aria-label="Item name"]').trigger("keydown.enter");
    expect(wrapper.text()).toContain("Prepare the launch notes");

    await wrapper.get('[aria-label="Archive item-1"]').trigger("click");
    await document_
      .get('[role="dialog"] [data-action="confirm-archive"]')
      .trigger("click");
    expect(document_.get("[data-archived-label]").text()).toBe("Archived");

    wrapper.unmount();
  });

  it("keeps an item's name when its new name is left blank", async () => {
    const wrapper = mount(ListDemo);

    await wrapper.get('[data-action="rename"]').trigger("click");
    await wrapper.get('[aria-label="Item name"]').setValue("   ");
    await wrapper.get('[aria-label="Item name"]').trigger("blur");

    expect(wrapper.find('[aria-label="Item name"]').exists()).toBe(false);
    expect(wrapper.get('[data-action="rename"]').text()).toBe(
      "Prepare launch notes"
    );
  });

  it("keeps renaming through the Enter that picks an IME candidate", async () => {
    const wrapper = mount(ListDemo);

    await wrapper.get('[data-action="rename"]').trigger("click");
    const input = wrapper.get('[aria-label="Item name"]');
    await input.setValue("準備");
    // Chrome and Firefox mark the Enter as composing; Safari ends the
    // composition first and sends keyCode 229. Either way its keyup follows.
    await input.trigger("keydown.enter", { isComposing: true });
    await input.trigger("keydown", { key: "Enter", keyCode: 229 });
    await input.trigger("keyup.enter");

    expect(wrapper.find('[aria-label="Item name"]').exists()).toBe(true);
  });
});
