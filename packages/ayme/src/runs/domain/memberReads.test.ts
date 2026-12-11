import { expect, it } from "vitest";

import {
  memberPathOf,
  noteCollectionElement,
  noteMemberRead,
  noteRegisteredPageObject,
} from "./memberReads";

function registered() {
  const page = {};
  noteRegisteredPageObject(page, "ListPage");
  return page;
}

it("names a value by the members it was read through, from the registered Page Object", () => {
  const page = registered();
  const [item] = noteMemberRead(page, "items", true, [{}]);
  const button = noteMemberRead(item!, "nameButton", false, {});

  expect(memberPathOf(button)).toBe("ListPage.items[0].nameButton");
});

it("notes a promise's value once it settles", async () => {
  const page = registered();
  const items = await noteMemberRead(page, "items", true, Promise.all([{}]));

  expect(memberPathOf(items[0]!)).toBe("ListPage.items[0]");
});

it("names an element taken from a Locator collection at its index, and none from a single Locator", () => {
  const page = registered();
  const rows = noteMemberRead(page, "rows", true, {});
  const button = noteMemberRead(page, "saveButton", false, {});
  const row = {};
  const saved = {};
  noteCollectionElement(rows, row, 2);
  noteCollectionElement(button, saved, 0);

  expect(memberPathOf(rows)).toBe("ListPage.rows");
  expect(memberPathOf(row)).toBe("ListPage.rows[2]");
  expect(memberPathOf(saved)).toBeUndefined();
});

it("names nothing a registered Page Object did not hand out, nor a Page Object that holds itself", () => {
  const loose = noteMemberRead({}, "saveButton", false, {});
  const cycle: { self?: object } = {};
  noteMemberRead(cycle, "self", false, cycle);

  expect(memberPathOf({})).toBeUndefined();
  expect(memberPathOf(loose)).toBeUndefined();
  expect(memberPathOf(cycle)).toBeUndefined();
});

it("keeps a registered Page Object's name when a member hands it out", () => {
  const page = registered();
  noteMemberRead({}, "page", false, page);

  expect(memberPathOf(page)).toBe("ListPage");
});
