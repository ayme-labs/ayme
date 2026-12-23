import { describe, expect, it } from "vitest";

import { dialogText, interactionTitle } from "./entryText";
import { entryId } from "../../../testing/ids";

const interaction = (details: Record<string, unknown>) => ({
  id: entryId("interaction_1"),
  type: "click",
  targetRef: "e5",
  ...details,
});

describe("how an Interaction reads in the window", () => {
  it("names a click", () => {
    expect(interactionTitle(interaction({}))).toBe("Click");
    expect(interactionTitle(interaction({ button: "left" }))).toBe("Click");
  });

  // Issue #1529: the page acted on the press, and no click followed it.
  it("names a press no click followed a press", () => {
    expect(
      interactionTitle(interaction({ button: "left", pressOnly: true }))
    ).toBe("Pressed");
  });

  // Issue #1558: the person may have meant only the word it selected.
  it("says of a double click that it selected text", () => {
    expect(
      interactionTitle(
        interaction({ button: "left", clickCount: 2, selectedText: true })
      )
    ).toBe("Click (selected text)");
  });

  it("names a click of the middle button a middle click", () => {
    expect(interactionTitle(interaction({ button: "middle" }))).toBe(
      "Middle-click"
    );
  });

  it("names a click of the right button a right-click", () => {
    expect(interactionTitle(interaction({ button: "right" }))).toBe(
      "Right-click"
    );
  });

  it("names a key press with its key and typing with its text", () => {
    expect(interactionTitle(interaction({ type: "press", key: "Enter" }))).toBe(
      "Press Enter"
    );
    expect(interactionTitle(interaction({ type: "fill", text: "Milk" }))).toBe(
      "Fill 'Milk'"
    );
  });

  it("names an assertion that an element is visible", () => {
    expect(interactionTitle(interaction({ type: "assertVisible" }))).toBe(
      "Assert"
    );
  });

  it("names a key press with no key, or typing with no text, by its kind alone", () => {
    expect(interactionTitle(interaction({ type: "press" }))).toBe("Press");
    expect(interactionTitle(interaction({ type: "fill" }))).toBe("Fill");
  });

  it("names another kind by its own name, whatever key or text it carries", () => {
    expect(
      interactionTitle(interaction({ type: "click", key: "Enter", text: "Go" }))
    ).toBe("Click");
  });

  it("names any other kind by its own name", () => {
    expect(interactionTitle(interaction({ type: "uncheck" }))).toBe("Uncheck");
  });
});

// Ticket #1765.
describe("how the dialog an Interaction opened reads in the window", () => {
  it("names the dialog by its kind and its message, and the person's answer", () => {
    expect(
      dialogText({ type: "confirm", message: "Delete Milk?", answer: "accept" })
    ).toBe('Confirm "Delete Milk?": OK');
    expect(
      dialogText({
        type: "confirm",
        message: "Delete Milk?",
        answer: "dismiss",
      })
    ).toBe('Confirm "Delete Milk?": Cancel');
    expect(
      dialogText({ type: "alert", message: "Saved", answer: "accept" })
    ).toBe('Alert "Saved": OK');
  });

  it("gives the text a prompt was accepted with", () => {
    expect(
      dialogText({
        type: "prompt",
        message: "Name?",
        answer: "accept",
        promptText: "Ada",
      })
    ).toBe('Prompt "Name?": OK with "Ada"');
  });

  it("says when the dialog was not answered, and names a dialog with no message by its kind alone", () => {
    expect(
      dialogText({ type: "beforeunload", message: "", answer: "unanswered" })
    ).toBe("Leave page: not answered");
  });
});
