// A declared element child's text in the Page Object Tree, read from a
// capture of the page by the element's Structural Ref, and how it changed,
// read from the Change Tree of two captures, which lists how each node
// changed itself: the notation `snapshot` uses, without refs or marks.
import {
  isSyntheticRef,
  projectStructuralNodeForest,
  renderCompactStructuralNodeForest,
  type AriaRef,
  selfChangesOf,
  type StructuralNode,
  type StructuralPropertyChange,
  StructuralTree,
  SyntheticAriaRefFactory,
} from "@ayme-dev/core/structural-observation";
import { end, MAX_LINE_LENGTH, start } from "./shortLine";

type Child = StructuralNode["children"][number];

/**
 * A node that only wraps its children, an unnamed `generic`, shows them in
 * its place, as Playwright's aria snapshot shows them.
 */
const wraps = (node: StructuralNode) =>
  node.role === "fragment" || (node.role === "generic" && !node.name);

/** `children` with each wrapping node replaced by its own children. */
const unwrapped = (children: readonly Child[]): Child[] =>
  children.flatMap((child) =>
    typeof child !== "string" && wraps(child)
      ? unwrapped(child.children)
      : [child]
  );

/** `nodes` as compact text without refs, marks or statuses. */
function render(
  roots: readonly Child[],
  children: (node: StructuralNode) => readonly Child[] = (node) =>
    unwrapped(node.children)
): string {
  return renderCompactStructuralNodeForest(
    projectStructuralNodeForest(
      {
        roots: unwrapped(roots),
        structuralNode: (node) => node,
        children,
      },
      { includeIdentity: false, includeStatus: false }
    )
  );
}

/**
 * The accessibility subtree of the element `tree` names `ref`, as compact
 * text without refs; "" when the tree has no such node.
 */
export function elementText(tree: StructuralTree, ref: AriaRef): string {
  const node = tree.getNode(ref);
  return node ? render([node]) : "";
}

function indent(lines: readonly string[], depth: number): string[] {
  return lines.map((line) => "  ".repeat(depth) + line);
}

const MAX_SIDE_LENGTH = 90;
// A change deeper than this leaves room for is past the lines a child shows, but is still written.
const MIN_SIDE_LENGTH = 20;

/** `text`, one side of a change at `depth`, with `…` for its middle when it
 * is too long: a state such as `[checked]` stands at the end, so an end cut
 * would hide the change. */
function side(text: string, depth: number): string {
  // Two sides, `- `, ` → ` and the indent fit a line, which would otherwise
  // be cut at its end and lose the new value or `(removed)`.
  const room = Math.floor((MAX_LINE_LENGTH - "-  → ".length - 2 * depth) / 2);
  const most = Math.max(MIN_SIDE_LENGTH, Math.min(MAX_SIDE_LENGTH, room));
  const last = Math.floor(most / 2);
  return text.length <= most
    ? text
    : `${start(text, most - 1 - last)}…${end(text, last)}`;
}

/** Lines that were added: `+ ` on the first, the rest kept aligned under it. */
function added(lines: readonly string[]): string[] {
  return lines.map((line, index) => (index === 0 ? "+ " : "  ") + line);
}

/** The lines of a listing that went away that are not nested in another,
 * each marked `(removed)`, to stand at `depth`. */
function removed(lines: readonly string[], depth = 0): string[] {
  return lines
    .filter((line) => !line.startsWith(" "))
    .map((line) => `${side(line.replace(/:$/, ""), depth)} (removed)`);
}

/** A value as the tree writes it: quoted when it must be, `""` for none. */
function scalar(value: string | undefined): string {
  return value === undefined ? '""' : render([value]).slice("- text: ".length);
}

/** A node's role, name and states, as the first line of its listing. */
function header(node: StructuralNode): string {
  const line = render([node.copy({ children: [], props: {} })]);
  // An unnamed `generic` writes no line of its own.
  return line === "" ? node.role : line.slice("- ".length);
}

function texts(node: StructuralNode): string[] {
  return node.children.filter((child) => typeof child === "string");
}

/** Whether a node's listing writes its one text on its own line. */
function textOnLine(node: StructuralNode): boolean {
  return node.children.length === 1 && typeof node.children[0] === "string";
}

/** A node's line as its listing writes it, its text on it when it sits there. */
function ownLine(node: StructuralNode): string {
  return textOnLine(node)
    ? `${header(node)}: ${scalar(node.children[0] as string)}`
    : header(node);
}

function isOnLine({ property }: StructuralPropertyChange): boolean {
  return property !== "text" && !property.startsWith("/");
}

/** A text or property that came, went or changed, under its `key`, to stand at `depth`. */
function valueLine(
  key: string,
  { from, to }: StructuralPropertyChange,
  depth: number
): string {
  if (from === undefined) return `+ - ${key}: ${scalar(to)}`;
  const old = side(`${key}: ${scalar(from)}`, depth);
  return to === undefined
    ? `- ${old} (removed)`
    : `- ${old} → ${side(scalar(to), depth)}`;
}

/**
 * The changes in the subtree of `node`, a node of `reconciled`, at `depth`:
 * a node that changed itself as its line `old → new`, with a property that
 * changed below it; one that went away as its line marked `(removed)`; one
 * that appeared in full after `+`; and the unchanged line of each node that
 * holds one of them. A node that only wraps its children is shown as them.
 * The first line is `node`'s own when it changed itself.
 */
function subtreeChanges(
  reconciled: StructuralTree,
  node: StructuralNode,
  depth: number
): string[] {
  // Stryker disable next-line OptionalChaining: every node of a Change Tree has a status
  const kind = node.status?.kind;
  if (kind === "added" || kind === "removed")
    return entered(reconciled, node, kind, depth);
  const changes = selfChangesOf(node);
  if (wraps(node) && !changes.some(isOnLine)) {
    // An unnamed `generic` has no props, so a change of its own off its line is its text.
    const [text] = changes;
    return [
      ...indent(text ? [valueLine("text", text, depth)] : [], depth),
      ...childChanges(reconciled, node, depth),
    ];
  }
  const inner = childChanges(reconciled, node, depth + 1);
  const line = changedLine(reconciled, node, changes, depth, inner.length > 0);
  if (line === undefined) return [];
  return [
    ...indent([line.head], depth),
    ...indent(line.below, depth + 1),
    ...inner,
  ];
}

/**
 * The line of `node`, a node of `reconciled` that changed as `changes` list,
 * to stand at `depth`, and the values listed below it; none when nothing on
 * it or below it changed and it `holds` no change.
 */
function changedLine(
  reconciled: StructuralTree,
  node: StructuralNode,
  changes: readonly StructuralPropertyChange[],
  depth: number,
  holds: boolean
): { head: string; below: string[] } | undefined {
  const text = changes.find(({ property }) => property === "text");
  const properties = changes
    .filter(({ property }) => property.startsWith("/"))
    .map((one) => valueLine(one.property, one, depth + 1));
  if (changes.some(isOnLine)) {
    const before = reconciled.getBeforeNode(node.ref) ?? node;
    // A changed line shows a text that sits on it; one that sits below the
    // line on either side is listed below it, as a property is.
    const below =
      text && !(textOnLine(before) && textOnLine(node))
        ? [valueLine("text", text, depth + 1)]
        : [];
    return {
      head: `- ${side(ownLine(before), depth)} → ${side(ownLine(node), depth)}`,
      below: [...below, ...properties],
    };
  }
  if (text)
    return {
      head: `- ${side(`${header(node)}: ${scalar(text.from)}`, depth)} → ${side(scalar(text.to), depth)}`,
      below: properties,
    };
  if (properties.length === 0 && !holds) return undefined;
  const line = ownLine(node);
  return {
    head: `- ${line}${line === header(node) ? ":" : ""}`,
    below: properties,
  };
}

/** Whether nothing in the subtree of `node` came, and what stayed changed
 * no more than where the focus is. */
function focusOnly(node: StructuralNode): boolean {
  return (
    // Stryker disable next-line OptionalChaining: every node of a Change Tree has a status
    node.status?.kind !== "added" &&
    selfChangesOf(node).every(({ property }) => property === "active") &&
    node.children.every(
      (child) => typeof child === "string" || focusOnly(child)
    )
  );
}

function childChanges(
  reconciled: StructuralTree,
  node: StructuralNode,
  depth: number
): string[] {
  return node.children.flatMap((child) =>
    typeof child === "string" ? [] : subtreeChanges(reconciled, child, depth)
  );
}

/** Whether every node below `node` came with it. */
function wholly(node: StructuralNode): boolean {
  return node.children.every(
    (child) =>
      typeof child === "string" ||
      // Stryker disable next-line OptionalChaining: every node of a Change Tree has a status
      (child.status?.kind === "added" && wholly(child))
  );
}

/**
 * A node that appeared or went away. One that went, in full with its first
 * line marked `(removed)`: what the page moved out of it is no longer in it.
 * One that came, in full after `+` when all it holds came with it, else its
 * own line alone, and below it the props and texts it brought and how what
 * the page moved into it changed; no line of its own when it only wraps its
 * children. Its lines stand at `depth`.
 */
function entered(
  reconciled: StructuralTree,
  node: StructuralNode,
  kind: "added" | "removed",
  depth: number
): string[] {
  const lines = render([node]).split("\n").filter(Boolean);
  if (kind === "removed") return indent(removed(lines, depth), depth);
  if (wholly(node)) return indent(added(lines), depth);
  const brought = [
    ...Object.entries(node.props).map(([key, to]) =>
      valueLine(`/${key}`, { property: `/${key}`, to }, depth + 1)
    ),
    ...texts(node).map((text) => `+ ${render([text])}`),
  ];
  if (wraps(node))
    return [
      ...indent(brought, depth),
      ...childChanges(reconciled, node, depth),
    ];
  return [
    ...indent([`+ - ${ownLine(node)}`], depth),
    ...indent(brought, depth + 1),
    ...childChanges(reconciled, node, depth + 1),
  ];
}

/**
 * The node of `reconciled` that the after capture's `ref` names, and the
 * ref the before capture named it by, if it was there: a synthetic ref
 * matched to a synthetic ref keeps the before one.
 */
function reconciledNode(
  reconciled: StructuralTree,
  ref: AriaRef
): { node: StructuralNode; before?: AriaRef } | undefined {
  const before = reconciled.getBeforeNodeForAfterRef(ref)?.ref;
  const node =
    (before !== undefined && isSyntheticRef(before) && isSyntheticRef(ref)
      ? reconciled.getNode(before)
      : undefined) ?? reconciled.getNode(ref);
  if (!node) return undefined;
  if (node.status?.kind === "added") return { node };
  return { node, before: before ?? ref };
}

/**
 * One element of a declared child: its ref in the capture the tree was read
 * from, which keeps every such element as a node, and its subtree there.
 */
export type ChildElement = {
  readonly ref: string;
  readonly text: string;
};

/** How a declared child's elements changed: `head` is the line the child's
 * name reads on, if one does, and `lines` go below the name. */
export type ElementChanges = {
  readonly head: string | undefined;
  readonly lines: readonly string[];
  /** Whether nothing came, and what stayed changed no more than where the
   * focus is, which a click moves whatever else it does. What only went is
   * not looked for: the child's text lacks its lines then. */
  readonly focusOnly?: boolean;
};

/** The captures a declared child's elements were read from: `before`, `after`, and the two reconciled. */
export type ElementCaptures = {
  readonly before: StructuralTree;
  readonly after: StructuralTree;
  readonly reconciled: StructuralTree;
  /** The ref each element of `before` has in `after`, while it is on the page. */
  readonly followed?: ReadonlyMap<string, string>;
};

/**
 * How the elements of a declared child changed between the capture
 * `before` was read from and the one `after` was read from, by the two
 * reconciled: an element that left the child marked `(removed)` on its
 * first line, one that joined it in full after `+`, and the changes inside
 * each element that stayed. Empty when nothing changed. A `single`
 * element's own line reads after the child's name only when the element
 * itself changed, as the tree shows its first line there; a change inside
 * it reads below.
 */
export function elementChanges(
  captures: ElementCaptures,
  before: readonly ChildElement[],
  after: readonly ChildElement[],
  single: boolean
): ElementChanges {
  const { reconciled, followed } = captures;
  const was = new Set(before.map(({ ref }) => ref));
  // By the ref each has in `after`; an element that left has none.
  const byRefNow = new Map(before.map((old) => [followed?.get(old.ref), old]));
  // By the ref each had before.
  const stayed = new Set<string>();
  const changes: string[] = [];
  const pairs: StructuralNode[] = [];
  let head: string | undefined;
  for (const element of after) {
    if (!element.text) continue;
    const found = reconciledNode(reconciled, element.ref as AriaRef);
    const pair =
      // Stryker disable next-line OptionalChaining: the reconciled tree holds every element the after capture does
      found?.before === undefined
        ? renamed(captures, byRefNow.get(element.ref), element)
        : was.has(found.before)
          ? { tree: reconciled, node: found.node, before: found.before }
          : undefined;
    if (pair) {
      stayed.add(pair.before);
      pairs.push(pair.node);
      const inside = single
        ? singleChanges(pair.tree, pair.node)
        : { head: undefined, lines: subtreeChanges(pair.tree, pair.node, 0) };
      head = inside.head;
      changes.push(...inside.lines);
    } else changes.push(...added(element.text.split("\n")));
  }
  const left = before
    .filter(({ ref, text }) => !stayed.has(ref) && text)
    .flatMap(({ text }) => removed(text.split("\n")));
  return {
    head,
    lines: [...left, ...changes],
    focusOnly: pairs.length === after.length && pairs.every(focusOnly),
  };
}

/**
 * `now`, an element that came to the page by core's reading, as `old`, the
 * element of the child before that is the same element of the page: a
 * renamed element, which Playwright's ref rule gives a new ref. Only when
 * core matched `old` to nothing, and it keeps its role. Their subtrees are
 * reconciled alone, so their roots pair. Undefined for any other pair.
 */
function renamed(
  { before, after, reconciled }: ElementCaptures,
  old: ChildElement | undefined,
  now: ChildElement
): { tree: StructuralTree; node: StructuralNode; before: string } | undefined {
  const from = old && before.getNode(old.ref as AriaRef);
  const to = after.getNode(now.ref as AriaRef);
  if (!from || !to) return undefined;
  // Core's pairing comes first: a node core matched takes the after ref,
  // so `old` keeps a node of its own only when core found it gone.
  if (!reconciled.getNode(from.ref)) return undefined;
  const refs = new SyntheticAriaRefFactory();
  const tree = StructuralTree.reconcile(
    new StructuralTree(from, refs),
    new StructuralTree(to, refs)
  );
  // Roots of another role do not pair: the old one reads removed, the new added.
  const [node] = tree.getRootNodes();
  // Stryker disable next-line OptionalChaining: a reconciled tree has a root, and every node of it a status
  return node?.status?.kind === "updated"
    ? { tree, node, before: from.ref }
    : undefined;
}

/**
 * How `node`, the one element of a single child, a node of `reconciled`
 * that stayed, changed: its own line as `head` when it changed itself, and
 * what changed inside it below.
 */
function singleChanges(
  reconciled: StructuralTree,
  node: StructuralNode
): ElementChanges {
  const changes = selfChangesOf(node);
  if (changes.length === 0)
    return { head: undefined, lines: childChanges(reconciled, node, 0) };
  const all = subtreeChanges(reconciled, node, 0);
  const [first, ...rest] = all;
  // A wrapper has no line of its own: its text reads on the child's line
  // only when nothing else changed and the text did not just come, as a
  // `+` there would read as the child's.
  if (
    wraps(node) &&
    !changes.some(isOnLine) &&
    (rest.length > 0 || first!.startsWith("+"))
  )
    return { head: undefined, lines: all };
  return {
    head: first!.slice("- ".length),
    lines: rest.map((line) => line.slice("  ".length)),
  };
}
