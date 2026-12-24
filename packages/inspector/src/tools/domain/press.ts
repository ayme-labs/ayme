import type { CollectionItem, ToolArguments } from "../../runs/domain";

/**
 * How far a run that has not ended is: it waits for its turn on the Tab,
 * which runs one tool at a time, or it runs.
 */
export type Progress = "waiting" | "running";

/**
 * How far a card's last run is, until it ends: the press it still follows
 * says so, which has a `rowId` once the Tab started it, and else its runs do.
 */
export function progressOf(
  pressed: { rowId?: string } | undefined,
  lastRunRuns: boolean
): Progress | undefined {
  if (pressed) return pressed.rowId ? "running" : "waiting";
  return lastRunRuns ? "running" : undefined;
}

/** What a run card's Run does when pressed. */
export type Press =
  /** Nothing: the tool's Page Object is not on the page. */
  | { kind: "absent" }
  /** Nothing: its last run has not ended. */
  | { kind: "busy"; progress: Progress }
  /** Opens the form, for the input the tool needs. */
  | { kind: "opens-form" }
  /**
   * Nothing: the input can't be sent as it is, or a rooted action has no
   * item to run on.
   */
  | { kind: "blocked"; why: "invalid-input" | "no-item" }
  /** Runs the tool with its input, on the item for a rooted action. */
  | { kind: "run"; input: ToolArguments; item?: CollectionItem };

/**
 * What pressing Run does, given the run card's state: nothing while the tool
 * is absent or its last run has not ended, then open the form when the tool
 * needs input and the form is closed, refuse while the input is invalid or a
 * rooted action has no item, and otherwise run.
 */
export function press(card: {
  present: boolean;
  /** How far its last run is, until it ends. */
  progress: Progress | undefined;
  /** Whether the tool needs input the view doesn't give. */
  needsInput: boolean;
  /** Whether the form shows: opened under the head, or always without one. */
  formOpen: boolean;
  /** Whether the input can't be sent as it is. */
  invalid: boolean;
  args: ToolArguments;
  /** Whether it's a rooted action, which runs on an item. */
  collection: boolean;
  /** For a rooted action: the item it runs on, if any. */
  target: CollectionItem | undefined;
}): Press {
  if (!card.present) return { kind: "absent" };
  if (card.progress) return { kind: "busy", progress: card.progress };
  if (card.needsInput && !card.formOpen) return { kind: "opens-form" };
  if (card.invalid) return { kind: "blocked", why: "invalid-input" };
  if (!card.collection) return { kind: "run", input: card.args };
  const { target } = card;
  if (!target) return { kind: "blocked", why: "no-item" };
  return {
    kind: "run",
    input: { id: target.id, args: card.args },
    item: target,
  };
}

/** What the card says of a run that has not ended. */
export const PROGRESS_TEXT: Record<Progress, string> = {
  waiting: "Waiting for its turn…",
  running: "Running…",
};

/** Run's tooltip: what its press does, or why it does nothing. */
function titleOf(
  pressed: Press,
  { action, itemGone }: { action: string; itemGone: boolean }
) {
  if (pressed.kind === "busy") return PROGRESS_TEXT[pressed.progress];
  if (pressed.kind === "opens-form") return "Fill in the arguments, then run";
  if (pressed.kind === "blocked" && pressed.why === "no-item")
    return itemGone
      ? "Pick an instance, then run"
      : "No item on the page to run on";
  return `Run ${action}`;
}

/** How a run card looks: what Run does and whether it's off, and its form. */
export type RunCardLook = {
  press: Press;
  /** Whether Run is off: its press would do nothing. */
  runDisabled: boolean;
  /** Run's tooltip. */
  runTitle: string;
  /** Whether the head can open and close the form. */
  canToggle: boolean;
  /** Whether the form shows. */
  showBody: boolean;
};

/**
 * How a run card looks, from the same state as what pressing Run does: Run
 * is off whenever its press would do nothing, and the form shows only for a
 * present tool, under the head once opened or always without one.
 */
export function runCardLook(card: {
  /** The tool's action, which Run's tooltip names. */
  action: string;
  present: boolean;
  progress: Progress | undefined;
  needsInput: boolean;
  /** Whether it shows its head, under which the form opens. */
  head: boolean;
  /** Whether the form is opened under the head. */
  open: boolean;
  /** Whether it has a form: fields to fill in, or an item to pick. */
  hasForm: boolean;
  invalid: boolean;
  args: ToolArguments;
  collection: boolean;
  target: CollectionItem | undefined;
  /** Whether it has no item because the one it ran on left the page. */
  itemGone: boolean;
}): RunCardLook {
  const showBody = card.present && (!card.head || card.open);
  const pressed = press({ ...card, formOpen: showBody });
  return {
    press: pressed,
    runDisabled: pressed.kind === "busy" || pressed.kind === "blocked",
    runTitle: titleOf(pressed, card),
    canToggle: card.present && card.hasForm,
    showBody,
  };
}
