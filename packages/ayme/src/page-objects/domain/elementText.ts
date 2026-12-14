// A declared element child's text in the Page Object Tree, read from a
// capture of the page by the element's Structural Ref, and how it changed,
// read from two captures reconciled: the notation `snapshot` uses, without
// refs or marks.
import {
  isSyntheticRef,
  projectStructuralNodeForest,
  renderCompactStructuralNodeForest,
  type AriaRef,
  type StructuralNode,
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

/** The lines of `node` alone: its own line and its text, none of its child nodes. */
function ownLines(node: StructuralNode): string[] {
  const texts = node.children.filter(
    (child): child is string => typeof child === "string"
  );
  if (!wraps(node)) return render([node], () => texts).split("\n");
  return texts.map((text) => render([text]));
}

const indent = (lines: readonly string[], depth: number) =>
  lines.map((line) => "  ".repeat(depth) + line);

/** Lines that were added: `+ ` on the first, the rest kept aligned under it. */
const added = (lines: readonly string[]) =>
  lines.length === 0 ? [] : [`+ ${lines[0]}`, ...indent(lines.slice(1), 1)];

/**
 * One line's change: `key: old → new` when only the value after the role,
 * name and states changed, else the whole line `old → new`.
 */
export function valueChange(before: string, after: string): string {
  const left = splitAriaLine(before);
  const right = splitAriaLine(after);
  if (left && right && left.key === right.key)
    return `${left.key}: ${left.value ?? '""'} → ${right.value ?? '""'}`;
  return `${before} → ${after.replace(/^- /, "")}`;
}

const ARIA_LINE =
  /^((?:- )?[^\s:"[\]]+(?: "(?:[^"\\]|\\.)*")?(?: \[[^\]]*\])*)(?::(?: (.*))?)?$/;

function splitAriaLine(
  line: string
): { key: string; value?: string } | undefined {
  const match = ARIA_LINE.exec(line);
  if (!match) return undefined;
  return match[2] === undefined
    ? { key: match[1]! }
    : { key: match[1]!, value: match[2] };
}

const textsOf = (node: StructuralNode) =>
  node.children.filter((child): child is string => typeof child === "string");

/**
 * How a node's texts changed, compared by position: a text that changed as
 * `text: old → new`, one that went `(removed)`, one that came after `+`.
 */
function textChanges(
  old: readonly string[],
  now: readonly string[]
): { line: string; paired: boolean }[] {
  const changes: { line: string; paired: boolean }[] = [];
  for (let at = 0; at < Math.max(old.length, now.length); at++) {
    const [was, is] = [old[at], now[at]];
    if (was === is) continue;
    if (was === undefined)
      changes.push({ line: `+ ${render([is!])}`, paired: false });
    else if (is === undefined)
      changes.push({ line: `${render([was])} (removed)`, paired: false });
    else
      changes.push({
        line: valueChange(render([was]), render([is])),
        paired: true,
      });
  }
  return changes;
}

/** A node's line without its texts, and its property lines by their key. */
function lineAndProperties(node: StructuralNode) {
  const [line, ...properties] = render([node], () => []).split("\n");
  return {
    // A line with lines below it ends in `:`; the change reads without it.
    line: properties.length ? line!.replace(/:$/, "") : line!,
    properties: new Map(
      properties.map((property) => {
        const own = property.slice(2);
        return [splitAriaLine(own)?.key ?? own, own];
      })
    ),
  };
}

function propertyChanges(
  old: ReadonlyMap<string, string>,
  now: ReadonlyMap<string, string>
): string[] {
  const changes = [...old]
    .filter(([key]) => !now.has(key))
    .map(([, line]) => `${line} (removed)`);
  for (const [key, line] of now) {
    const was = old.get(key);
    if (was === undefined) changes.push(`+ ${line}`);
    else if (was !== line) changes.push(valueChange(was, line));
  }
  return changes;
}

/**
 * How a node's own lines changed: its line as `old → new` when it changed,
 * and below it the property and text lines that changed; or, when its role
 * or name changed, the lines as they read before this change, what was
 * there and then what is, since whether a renamed node is the same one is
 * not settled (#1721 leaves it out).
 */
type OwnChange = { line?: string; below: string[] } | { replaced: string[] };

function ownChange(
  before: StructuralNode,
  node: StructuralNode
): OwnChange | undefined {
  const old = ownLines(before);
  const now = ownLines(node);
  const renamed = before.role !== node.role || before.name !== node.name;
  if (old.length === 1 && now.length === 1) {
    const line = valueChange(old[0]!, now[0]!);
    return renamed ? { replaced: [line] } : { line, below: [] };
  }
  if (renamed)
    return {
      replaced: [
        ...(old.length ? [`${old[0]} (removed)`, ...old.slice(1)] : []),
        ...added(now),
      ],
    };
  const [was, is] = [lineAndProperties(before), lineAndProperties(node)];
  const [oldTexts, texts] = [textsOf(before), textsOf(node)];
  // A node's one text is its value, which reads on its line, with `""` for none.
  const valued = oldTexts.length <= 1 && texts.length <= 1;
  const withValue = (line: string, texts: readonly string[]) =>
    texts[0] === undefined
      ? line
      : `${line}: ${render([texts[0]]).replace(/^- text: /, "")}`;
  const [lineWas, lineIs] = valued
    ? [withValue(was.line, oldTexts), withValue(is.line, texts)]
    : [was.line, is.line];
  const below = [
    ...propertyChanges(was.properties, is.properties),
    ...(valued ? [] : textChanges(oldTexts, texts).map(({ line }) => line)),
  ];
  if (lineWas === lineIs && below.length === 0) return undefined;
  return {
    line: lineWas === lineIs ? undefined : valueChange(lineWas, lineIs),
    below,
  };
}

/** A node that went away: its line marked `(removed)`, a wrapper's texts and children in its place. */
function removedLines(node: StructuralNode): string[] {
  if (!wraps(node)) return [`${ownLines(node)[0]} (removed)`];
  return node.children.flatMap((child) =>
    typeof child === "string"
      ? [`${render([child])} (removed)`]
      : removedLines(child)
  );
}

/** `node`'s line as it is, above changes below it: ending in `:`, as the tree writes a line with lines below it. */
function asOwner(node: StructuralNode): string {
  const line = ownLines(node)[0]!;
  return line.endsWith(":") || splitAriaLine(line)?.value !== undefined
    ? line
    : `${line}:`;
}

/**
 * A change in an element, kept as structure until it is written, so which
 * node a line belongs to is never read back from text: lines for what went
 * or came, a text of a node that only wraps its children, or a node that
 * stayed with its own change and the changes inside it.
 */
type Change =
  | { kind: "lines"; lines: string[]; element?: true }
  | { kind: "text"; line: string; paired: boolean }
  | {
      kind: "node";
      node: StructuralNode;
      own?: OwnChange;
      inner: Change[];
    };

/** The changes in the subtree of `node`, a node of `reconciled`. */
function subtreeChanges(
  reconciled: StructuralTree,
  node: StructuralNode
): Change[] {
  const status = node.status;
  if (status?.kind === "added") {
    const text = render([node]);
    return text ? [{ kind: "lines", lines: added(text.split("\n")) }] : [];
  }
  if (status?.kind === "removed")
    return [{ kind: "lines", lines: removedLines(node) }];
  const before =
    status?.kind === "updated" && status.selfChanged
      ? reconciled.getBeforeNode(node.ref)
      : undefined;
  const inner = node.children.flatMap((child) =>
    typeof child === "string" ? [] : subtreeChanges(reconciled, child)
  );
  if (wraps(node) && (!before || wraps(before)))
    return [
      ...(before ? textChanges(textsOf(before), textsOf(node)) : []).map(
        (text): Change => ({ kind: "text", ...text })
      ),
      ...inner,
    ];
  const own = before ? ownChange(before, node) : undefined;
  return own || inner.length ? [{ kind: "node", node, own, inner }] : [];
}

/**
 * `changes` as lines at `depth`: a node that stayed on its own line, as it
 * changed or, when only what is below it changed, as it is, and the changes
 * below it one level deeper.
 */
function written(changes: readonly Change[], depth: number): string[] {
  return changes.flatMap((change) => {
    if (change.kind === "lines") return indent(change.lines, depth);
    if (change.kind === "text") return indent([change.line], depth);
    const { own, inner } = change;
    if (own && "replaced" in own)
      return [...indent(own.replaced, depth), ...written(inner, depth + 1)];
    return [
      ...indent([own?.line ?? asOwner(change.node)], depth),
      ...indent(own?.below ?? [], depth + 1),
      ...written(inner, depth + 1),
    ];
  });
}

/** What the tree shows of `children` in the after capture: wrappers by their children, nothing that went away. */
const shown = (children: readonly Child[]): Child[] =>
  children.flatMap((child) =>
    typeof child === "string"
      ? [child]
      : child.status?.kind === "removed"
        ? []
        : wraps(child)
          ? shown(child.children)
          : [child]
  );

/**
 * A single element's changes when the tree shows its one node, or its one
 * text, on the child's line: that node's own change on the line, the changes
 * inside it below. Undefined when anything else changed beside it, which
 * then reads below the child's name with the node it belongs to.
 */
function onChildLine(
  changes: readonly Change[],
  node: StructuralNode | undefined
): ElementChanges | undefined {
  if (changes.length !== 1) return undefined;
  const change = changes[0]!;
  if (!node)
    // One element that left a single child, with nothing in its place.
    return change.kind === "lines" &&
      change.element &&
      change.lines.length === 1
      ? { line: change.lines[0]!.slice(2), lines: [] }
      : undefined;
  const roots = shown([node]);
  if (roots.length !== 1) return undefined;
  const root = roots[0]!;
  if (typeof root === "string")
    return change.kind === "text" && change.paired
      ? { line: change.line.slice(2), lines: [] }
      : undefined;
  if (change.kind !== "node" || change.node !== root) return undefined;
  const { own, inner } = change;
  if (own && "replaced" in own)
    return inner.length === 0 && own.replaced.length === 1
      ? { line: own.replaced[0]!.slice(2), lines: [] }
      : { lines: [...own.replaced, ...written(inner, 0)] };
  const line = own?.line ?? (own?.below.length ? asOwner(root) : undefined);
  return {
    line: line?.slice(2),
    lines: [...(own?.below ?? []), ...written(inner, 0)],
  };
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

/**
 * How a declared child's elements changed: `line` to follow the child's
 * name, when the tree shows a single element's line there, and the lines
 * below it, indented under the name.
 */
export type ElementChanges = { line?: string; lines: string[] };

/**
 * How the elements of a declared child changed between the capture
 * `before` was read from and the one `after` was read from, by `reconciled`,
 * the two reconciled: an element that left the child marked `(removed)` on
 * each of its top lines, one that joined it in full after `+`, and the
 * changes inside each element that stayed, each under the node it belongs
 * to. Empty when nothing changed.
 */
export function elementChanges(
  reconciled: StructuralTree,
  before: readonly ChildElement[],
  after: readonly ChildElement[],
  single: boolean
): ElementChanges {
  const was = new Set(before.map(({ ref }) => ref));
  const stayed = new Set<string>();
  const changes: Change[] = [];
  let only: StructuralNode | undefined;
  for (const element of after) {
    if (!element.text) continue;
    const found = reconciledNode(reconciled, element.ref as AriaRef);
    if (found?.before !== undefined && was.has(found.before)) {
      stayed.add(found.before);
      only = found.node;
      changes.push(...subtreeChanges(reconciled, found.node));
    } else
      changes.push({ kind: "lines", lines: added(element.text.split("\n")) });
  }
  const removed = before
    .filter(({ ref, text }) => !stayed.has(ref) && text)
    .map(({ text }): Change => ({
      kind: "lines",
      element: true,
      lines: text
        .split("\n")
        .filter((line) => !line.startsWith(" "))
        .map((line) => `${line} (removed)`),
    }));
  const all = [...removed, ...changes];
  return (
    (single && after.length === 1 ? onChildLine(all, only) : undefined) ?? {
      lines: written(all, 0),
    }
  );
}
