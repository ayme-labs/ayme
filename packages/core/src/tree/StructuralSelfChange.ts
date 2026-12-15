import type { StructuralChild, StructuralNode } from "./StructuralNode";

/**
 * One way a node changed itself between two captures: its role, its name,
 * its own `text`, one of its states, its `cursor`, one of its props under
 * its name with a slash, such as `/url`, or an enrichment under its kind's
 * key. A value is written as the snapshot writes it, such as "true",
 * "mixed" or "2"; one that was absent, empty or false is left out.
 */
export type StructuralPropertyChange = {
  readonly property: string;
  readonly from?: string;
  readonly to?: string;
};

/** The states a node can have, in the order a snapshot lists them. */
const STATES = [
  "checked",
  "disabled",
  "expanded",
  "active",
  "selected",
  "pressed",
  "level",
] as const;

const written = (value: string | number | boolean | undefined) =>
  value === undefined || value === "" || value === false
    ? undefined
    : String(value);

const isText = (child: StructuralChild): child is string =>
  typeof child === "string";

/** A node's own texts, in the order of the page. */
const ownText = (node: StructuralNode) =>
  node.children.filter(isText).join(" ");

const elementCount = (node: StructuralNode) =>
  node.children.filter((child) => !isText(child)).length;

/** A node's own texts with `…` where its child elements stand among them,
 * so a text that only moved past a child element reads differently. */
const placedText = (node: StructuralNode) =>
  node.children
    .map((child) => (isText(child) ? child : "…"))
    .filter(
      (part, index, parts) =>
        part !== "…" ||
        // Stryker disable next-line ArithmeticOperator: keeping the last of a run of elements instead of the first reads the same
        parts[index - 1] !== "…"
    )
    .join(" ");

/**
 * How `after` changed itself from `before`, the same element in an earlier
 * capture: what a Change Tree's status lists for a node it marks as changed
 * itself. Empty when the node is the same apart from its children.
 */
export function selfChanges(
  before: StructuralNode,
  after: StructuralNode
): StructuralPropertyChange[] {
  const changes: StructuralPropertyChange[] = [];
  const compare = (
    property: string,
    from: string | number | boolean | undefined,
    to: string | number | boolean | undefined
  ) => {
    const was = written(from);
    const is = written(to);
    if (was !== is)
      changes.push({
        property,
        ...(was === undefined ? {} : { from: was }),
        ...(is === undefined ? {} : { to: is }),
      });
  };
  compare("role", before.role, after.role);
  compare("name", before.name, after.name);
  const [textBefore, textAfter] = [ownText(before), ownText(after)];
  // Where the texts stand among the child elements counts only while the
  // elements are as many: one that came or went is a change of its own.
  if (textBefore === textAfter && elementCount(before) === elementCount(after))
    compare("text", placedText(before), placedText(after));
  else compare("text", textBefore, textAfter);
  for (const state of STATES)
    compare(state, before.state[state], after.state[state]);
  compare(
    "cursor",
    before.cursorPointer && "pointer",
    after.cursorPointer && "pointer"
  );
  for (const key of new Set([
    ...Object.keys(before.props),
    ...Object.keys(after.props),
  ]))
    compare(`/${key}`, before.props[key], after.props[key]);
  changes.push(...before.enrichmentChanges(after));
  return changes;
}

/** How a node of a Change Tree changed itself, as its status lists it; none
 * for a node that did not. */
export const selfChangesOf = ({
  status,
}: StructuralNode): readonly StructuralPropertyChange[] =>
  status !== undefined && "changes" in status ? status.changes : [];
