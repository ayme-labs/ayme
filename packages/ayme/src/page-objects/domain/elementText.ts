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
  type StructuralTree,
} from "@ayme-dev/core/structural-observation";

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

const indent = (lines: readonly string[], depth: number) =>
  lines.map((line) => "  ".repeat(depth) + line);

/** Lines that were added: `+ ` on the first, the rest kept aligned under it. */
const added = (lines: readonly string[]) => [
  `+ ${lines[0]}`,
  ...indent(lines.slice(1), 1),
];

/** A value as the tree writes it: quoted when it must be, `""` for none. */
const scalar = (value: string | undefined) =>
  value === undefined ? '""' : render([value]).replace(/^- text: /, "");

/** A node's role, name and states, as the first line of its listing. */
function header(node: StructuralNode): string {
  const line = render([node.copy({ children: [], props: {} })]).replace(
    /^- /,
    ""
  );
  return line === "" ? node.role : line;
}

const texts = (node: StructuralNode) =>
  node.children.filter((child): child is string => typeof child === "string");

/** Whether a node's listing writes its one text on its own line. */
const textOnLine = (node: StructuralNode) =>
  node.children.length === 1 && typeof node.children[0] === "string";

/** A node's line as its listing writes it, its text on it when it sits there. */
const ownLine = (node: StructuralNode) =>
  textOnLine(node)
    ? `${header(node)}: ${scalar(node.children[0] as string)}`
    : header(node);

const isOnLine = ({ property }: StructuralPropertyChange) =>
  property !== "text" && !property.startsWith("/");

/** A text or property that came, went or changed, under its `key`. */
function valueLine(
  key: string,
  { from, to }: StructuralPropertyChange
): string {
  if (from === undefined) return `+ - ${key}: ${scalar(to)}`;
  if (to === undefined) return `- ${key}: ${scalar(from)} (removed)`;
  return `- ${key}: ${scalar(from)} → ${scalar(to)}`;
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
  const kind = node.status?.kind;
  if (kind === "added" || kind === "removed")
    return indent(entered(reconciled, node, kind), depth);
  const changes = selfChangesOf(node);
  const text = changes.find(({ property }) => property === "text");
  const properties = changes.filter(({ property }) => property.startsWith("/"));
  const onLine = changes.some(isOnLine);
  const wrapper = wraps(node) && !onLine;
  const inner = childChanges(reconciled, node, wrapper ? depth : depth + 1);
  if (wrapper)
    return [
      ...(text ? indent([valueLine("text", text)], depth) : []),
      ...inner,
    ];
  const before = reconciled.getBeforeNode(node.ref) ?? node;
  // A changed line shows a text that sits on it; one that sits below the
  // line on either side is listed below it, as a property is.
  const below =
    onLine && text && !(textOnLine(before) && textOnLine(node))
      ? [valueLine("text", text)]
      : [];
  const line = onLine
    ? `- ${ownLine(before)} → ${ownLine(node)}`
    : text
      ? `- ${header(node)}: ${scalar(text.from)} → ${scalar(text.to)}`
      : properties.length || inner.length
        ? `- ${ownLine(node)}${ownLine(node) === header(node) ? ":" : ""}`
        : undefined;
  if (line === undefined) return [];
  return [
    ...indent([line], depth),
    ...indent(
      [...below, ...properties.map((one) => valueLine(one.property, one))],
      depth + 1
    ),
    ...inner,
  ];
}

const childChanges = (
  reconciled: StructuralTree,
  node: StructuralNode,
  depth: number
) =>
  node.children.flatMap((child) =>
    typeof child === "string" ? [] : subtreeChanges(reconciled, child, depth)
  );

/** Whether every node below `node` came or went with it. */
const wholly = (node: StructuralNode, kind: string): boolean =>
  node.children.every(
    (child) =>
      typeof child === "string" ||
      (child.status?.kind === kind && wholly(child, kind))
  );

/**
 * A node that appeared or went away: in full, after `+` or with its first
 * line marked `(removed)`, when all it holds came or went with it. Else
 * its own line alone, and below it how what it holds changed, as content
 * the page moved into it or out of it keeps its own status; nothing of its
 * own when it only wraps its children.
 */
function entered(
  reconciled: StructuralTree,
  node: StructuralNode,
  kind: "added" | "removed"
): string[] {
  const mark = (lines: readonly string[]) =>
    kind === "added"
      ? lines.length === 0
        ? []
        : added(lines)
      : lines
          .filter((line) => !line.startsWith(" "))
          .map((line) => `${line.replace(/:$/, "")} (removed)`);
  if (wholly(node, kind))
    return mark(render([node]).split("\n").filter(Boolean));
  if (wraps(node))
    return [
      ...texts(node).flatMap((text) => mark([render([text])])),
      ...childChanges(reconciled, node, 0),
    ];
  return [
    ...mark([`- ${ownLine(node)}`]),
    // A text it brought is new; one it took away went with it.
    ...indent(
      kind === "added" ? texts(node).map((text) => `+ ${render([text])}`) : [],
      1
    ),
    ...childChanges(reconciled, node, 1),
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
 * name reads on, when one does, and `lines` go below the name. */
export type ElementChanges = {
  readonly head?: string;
  readonly lines: readonly string[];
};

/**
 * How the elements of a declared child changed between the capture
 * `before` was read from and the one `after` was read from, by `reconciled`,
 * the two reconciled: an element that left the child marked `(removed)` on
 * its first line, one that joined it in full after `+`, and the changes
 * inside each element that stayed. Empty when nothing changed. A `single`
 * element's own line reads after the child's name only when the element
 * itself changed, as the tree shows its first line there; a change inside
 * it reads below.
 */
export function elementChanges(
  reconciled: StructuralTree,
  before: readonly ChildElement[],
  after: readonly ChildElement[],
  single: boolean
): ElementChanges {
  const was = new Map(before.map((element) => [element.ref, element]));
  const stayed = new Set<string>();
  const changes: string[] = [];
  let head: string | undefined;
  for (const element of after) {
    if (!element.text) continue;
    const found = reconciledNode(reconciled, element.ref as AriaRef);
    if (found?.before !== undefined && was.has(found.before)) {
      stayed.add(found.before);
      if (!single) changes.push(...subtreeChanges(reconciled, found.node, 0));
      else if (selfChangesOf(found.node).length === 0)
        changes.push(...childChanges(reconciled, found.node, 0));
      else {
        const all = subtreeChanges(reconciled, found.node, 0);
        // A wrapper has no line of its own: its text reads on the child's
        // line only when nothing else changed.
        const shown =
          !wraps(found.node) || selfChangesOf(found.node).some(isOnLine);
        if (shown || all.length === 1) {
          head = all[0]?.replace(/^- /, "");
          changes.push(
            ...all.slice(1).map((line) => (shown ? line.slice(2) : line))
          );
        } else changes.push(...all);
      }
    } else changes.push(...added(element.text.split("\n")));
  }
  const removed = before
    .filter(({ ref, text }) => !stayed.has(ref) && text)
    .flatMap(({ text }) =>
      text
        .split("\n")
        .filter((line) => !line.startsWith(" "))
        .map((line) => `${line} (removed)`)
    );
  const lines = [...removed, ...changes];
  // An element that left a single child alone reads on the child's line.
  if (
    single &&
    stayed.size === 0 &&
    lines.length === 1 &&
    lines[0]!.startsWith("- ")
  )
    return { head: lines[0]!.slice(2), lines: [] };
  return { ...(head === undefined ? {} : { head }), lines };
}
