import { expect, it } from "vitest";
import type { AriaRef } from "@ayme-dev/core/structural-observation";
import { treeRead } from "../../../testing/pageObjectTree.testSupport";
import { pageObjectIdOf } from "./pageObjectId";
import { pageObjectTargets } from "./pageObjectTargets";

// SPIKE (recorder Page Objects): who holds each element of a read's capture.

/** An inbox of two messages: each has a star a member declares and a snooze
 * none does, and the page has a button no Page Object reaches. */
function inbox() {
  const read = treeRead(
    [
      '- textbox "Subject" [ref=e1]',
      '- button "Redraw" [ref=e2]',
      '- list "Messages" [ref=e3]:',
      "  - listitem [ref=e4]:",
      '    - button "Star" [ref=e5]:',
      "      - img [ref=e6]",
      '    - button "Snooze" [ref=e7]',
      "  - listitem [ref=e8]:",
      '    - button "Star" [ref=e9]',
      '    - button "Snooze" [ref=e10]',
    ].join("\n"),
    (elements) => [
      {
        className: "InboxPage",
        children: [
          elements("subjectInput", "e1"),
          {
            kind: "objects",
            name: "messages",
            objects: [
              ["e5", 1],
              ["e9", 2],
            ].map(([star, n]) => ({
              className: "InboxMessage",
              id: pageObjectIdOf(n as number),
              children: [elements("starButton", star as string)],
            })),
          },
        ],
      },
    ]
  );
  const messages = read.objects[0]!.children[1]!;
  if (messages.kind !== "objects") throw new Error("not a collection");
  return {
    ...read,
    roots: new Map([
      [messages.objects[0]!, "e4" as AriaRef],
      [messages.objects[1]!, "e8" as AriaRef],
    ]),
  };
}

it("names the holder of each element of the page, in the page's order", () => {
  const { owners, nodes } = pageObjectTargets(inbox());

  expect(
    nodes.map(([role, name, owner]) => [role, name, owners[owner] ?? null])
  ).toEqual([
    ["textbox", "Subject", "InboxPage.subjectInput"],
    ["button", "Redraw", null],
    ["list", "Messages", null],
    ["listitem", "", "inside InboxMessage (po1), under no member"],
    ["button", "Star", "InboxMessage.starButton (po1)"],
    ["img", "", "inside InboxMessage.starButton (po1)"],
    ["button", "Snooze", "inside InboxMessage (po1), under no member"],
    ["listitem", "", "inside InboxMessage (po2), under no member"],
    ["button", "Star", "InboxMessage.starButton (po2)"],
    ["button", "Snooze", "inside InboxMessage (po2), under no member"],
  ]);
});
