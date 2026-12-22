import type {
  InteractionDetails,
  RecordedDialog,
} from "@ayme-dev/recorder/contract";

/** What an Interaction is called in the window, such as "Press Enter",
 * "Right-click", "Middle-click", "Pressed" for a press the page acted on
 * that no click followed, or "Click (selected text)" for a double click that
 * selected a word. */
export function interactionTitle(interaction: InteractionDetails): string {
  const { type, key, text, button, pressOnly, selectedText } = interaction;
  if (type === "click" && pressOnly === true) return "Pressed";
  if (type === "click" && button === "right") return "Right-click";
  if (type === "click" && button === "middle") return "Middle-click";
  if (type === "click" && selectedText === true) return "Click (selected text)";
  if (type === "press" && typeof key === "string") return `Press ${key}`;
  if (type === "fill" && typeof text === "string") return `Fill '${text}'`;
  if (type === "assertVisible") return "Assert";
  return type.charAt(0).toUpperCase() + type.slice(1);
}

const DIALOG_NAMES: Record<RecordedDialog["type"], string> = {
  alert: "Alert",
  confirm: "Confirm",
  prompt: "Prompt",
  beforeunload: "Leave page",
};

/** The dialog an Interaction opened and the person's answer, such as
 * `Confirm "Delete Milk?": OK`, or `Prompt "Name?": OK with "Ada"`. */
export function dialogText(dialog: RecordedDialog): string {
  const { type, message, answer, promptText } = dialog;
  const opened = message
    ? `${DIALOG_NAMES[type]} "${message}"`
    : DIALOG_NAMES[type];
  if (answer === "unanswered") return `${opened}: not answered`;
  if (answer === "dismiss") return `${opened}: Cancel`;
  return promptText === undefined
    ? `${opened}: OK`
    : `${opened}: OK with "${promptText}"`;
}
