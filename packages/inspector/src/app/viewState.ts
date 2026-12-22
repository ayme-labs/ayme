import {
  type LensId,
  pageSelection,
  type Selection,
} from "../navigation/domain";
import type { ObjectTree } from "../page-model/domain";

/** The key of the Inspector's view state in the tab's storage. */
export const viewStateKey = "ayme-inspector:view";

/**
 * Where the person was in the Inspector: the lens, the selection, the Runs
 * region and how the Page lens's object tree is opened up. It is kept for the tab, so a reload comes back to it.
 */
export type ViewState = {
  lens: LensId;
  selection: Selection;
  runs: {
    open: boolean;
    /** Whether Runs lists every run, not only the selection's. */
    all: boolean;
  };
  objectTree: ObjectTree;
};

export const defaultViewState: ViewState = {
  lens: "page",
  selection: pageSelection,
  runs: { open: true, all: false },
  objectTree: { open: {} },
};

const lenses: readonly LensId[] = ["page", "model", "tools", "record"];

/**
 * The view state with a new selection. The object tree has not opened the
 * objects around it yet, even when it was not showing as it changed.
 */
export function withSelection(
  current: ViewState,
  selection: Selection
): ViewState {
  return {
    ...current,
    selection,
    objectTree: { open: current.objectTree.open },
  };
}

/**
 * The view state in a stored value. Each value that is missing or malformed
 * falls back to its default.
 */
export function decodeViewState(stored: unknown): ViewState {
  if (!isRecord(stored)) return defaultViewState;
  const runs = isRecord(stored.runs) ? stored.runs : {};
  return {
    lens: lenses.find((lens) => lens === stored.lens) ?? defaultViewState.lens,
    selection: decodeSelection(stored.selection),
    runs: {
      open:
        typeof runs.open === "boolean" ? runs.open : defaultViewState.runs.open,
      all: typeof runs.all === "boolean" ? runs.all : defaultViewState.runs.all,
    },
    objectTree: decodeObjectTree(stored.objectTree),
  };
}

/** The stored object tree: each path with a true or false. */
function decodeObjectTree(stored: unknown): ObjectTree {
  if (!isRecord(stored)) return defaultViewState.objectTree;
  const open = isRecord(stored.open) ? stored.open : {};
  return {
    open: Object.fromEntries(
      Object.entries(open).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === "boolean"
      )
    ),
    ...(isText(stored.revealed) ? { revealed: stored.revealed } : {}),
  };
}

/** A stored selection; anything else goes back to the page. */
function decodeSelection(stored: unknown): Selection {
  if (!isRecord(stored)) return pageSelection;
  const { kind } = stored;
  if (kind === "member" && isText(stored.path))
    return {
      kind,
      path: stored.path,
      ...(isText(stored.model) ? { model: stored.model } : {}),
    };
  if (kind === "object" && isText(stored.path))
    return { kind, path: stored.path };
  if (kind === "model" && isText(stored.className))
    return { kind, className: stored.className };
  if (kind === "tool" && isText(stored.name))
    return { kind, name: stored.name };
  return pageSelection;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}
