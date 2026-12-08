import {
  AriaRefSchema,
  StructuralTree,
  SyntheticAriaRefFactory,
  type AriaRef,
  type StructuralNode,
} from "@ayme-dev/core/structural-observation";

import { ownName } from "./elementNames";
import type { InteractionReport, PressedElement } from "./recorded";
import { snapshotRef, type SnapshotRef } from "./refs";

const nodes = (node: StructuralNode) =>
  node.children.filter((child) => typeof child !== "string");

/** The way down to a ref: the place among its siblings of each node on it. */
function pathTo(
  roots: readonly StructuralNode[],
  ref: AriaRef
): number[] | undefined {
  for (const [index, node] of roots.entries()) {
    if (node.ref === ref) return [index];
    const below = pathTo(nodes(node), ref);
    if (below) return [index, ...below];
  }
  return undefined;
}

/** One document of a snapshot: the page (`frame` is null), or a frame,
 * whose elements the snapshot lists under its iframe. */
export type Scope = {
  readonly frame: StructuralNode | null;
  readonly roots: StructuralNode[];
};

/** The step of Playwright's selector that goes into a frame. */
const ENTERS_FRAME = "internal:control=enter-frame";
/** The step that starts a selector found in any frame. */
const ANY_FRAME = "internal:control=any-frame";

/**
 * A selector's steps, as Playwright joins them with " >> ". A " >> " inside a
 * quoted value, such as an element's name, belongs to its step; a quote
 * escaped with a backslash does not end the value.
 */
export function selectorSteps(selector: string): string[] {
  const steps: string[] = [];
  let start = 0;
  let quote: string | null = null;
  // Stryker disable next-line EqualityOperator: equivalent, since past the selector's end there is no character to end a value or start a step
  for (let at = 0; at < selector.length; at += 1) {
    const char = selector[at]!;
    if (quote !== null) {
      if (char === "\\") at += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (selector.startsWith(" >> ", at)) {
      steps.push(selector.slice(start, at));
      start = at + 4;
      at += 3;
    }
  }
  steps.push(selector.slice(start));
  return steps;
}

/**
 * The documents of a snapshot an input may have been given to, from what its
 * report says of where it happened. Playwright's selector names the frames
 * it enters on its way to the target, so it says how deep in frames the
 * target is: not at all for the page, which is then the one document; once
 * for a frame of the page, and so on, which leaves every frame that deep.
 * From Playwright 1.63 a target two or more frames deep is written with an
 * "any frame" step first and only as many frame-entering steps as are
 * needed to find its frame: it is in a frame deeper than those steps, which
 * leaves every such frame. None for a report with no selector: nothing says
 * where the input happened.
 */
export function scopesFor(
  tree: StructuralTree,
  selector: string | null
): Scope[] {
  if (selector === null) return [];
  const steps = selectorSteps(selector);
  const entered = steps.filter((step) => step === ENTERS_FRAME).length;
  const anyFrame = steps[0] === ANY_FRAME;
  if (entered === 0 && !anyFrame)
    return [{ frame: null, roots: tree.getRootNodes() }];
  // How many frames are around the iframe of a candidate document.
  const fits = (around: number) =>
    anyFrame ? around >= entered : around === entered - 1;
  const frames: StructuralNode[] = [];
  tree.walk((node) => {
    const around = tree
      .getAncestorsOf(node.ref)
      .filter((ancestor) => ancestor.role === "iframe").length;
    if (node.role === "iframe" && fits(around)) frames.push(node);
  });
  return frames.map((frame) => ({ frame, roots: nodes(frame) }));
}

/** Whether a picture's top level is that of a scope: the same roles and
 * names, in order. */
function fitsScope(
  picture: readonly StructuralNode[],
  roots: readonly StructuralNode[]
): boolean {
  return (
    picture.length === roots.length &&
    picture.every(
      (node, index) =>
        node.role === roots[index]!.role && node.name === roots[index]!.name
    )
  );
}

/**
 * The ref, in the report's own picture, of the element the report names:
 * the target, or its nearest ancestor the picture lists when the target is
 * missing from it.
 */
function namedInPicture(
  picture: StructuralTree,
  target: NonNullable<InteractionReport["target"]>
): AriaRef | undefined {
  // Stryker disable next-line ArrayDeclaration: equivalent, since a candidate that is no ref of the picture is passed over
  const ancestors = target.ancestors ?? [];
  for (const candidate of [target.ref, ...ancestors]) {
    // A target the picture does not list has no ref: null is no ref.
    const parsed = AriaRefSchema.safeParse(candidate);
    if (parsed.success && picture.hasNode(parsed.data)) return parsed.data;
  }
  return undefined;
}

/**
 * The ref of a pressed element in the read before its press, from what the
 * page named of it and of the elements above it, nearest first (#1529): the
 * first of them that one node of the read has the role and name of, and,
 * for a paragraph, its own text, as whoever shows a recorder labels it
 * (`ownName`), inside each element above it that the read lists once. One
 * with no role the page could tell is passed over, since a name alone can
 * fit another kind of element, and so is one two nodes fit alike: no other
 * element is written in its place.
 */
function pressedIn(
  before: StructuralTree,
  pressed: readonly PressedElement[]
): SnapshotRef | undefined {
  // Stryker disable next-line ArrayDeclaration: equivalent, since a text in the list has no role, so it fits no pressed element
  const all: StructuralNode[] = [];
  before.walk((node) => all.push(node));
  const textOf = (node: StructuralNode) => {
    const own = ownName(node);
    return own?.byText ? own.name : "";
  };
  /** The one node of the read that has a pressed element's role and name,
   * and its text when the page gave one. */
  const only = ({ role, name, text }: PressedElement) => {
    const fits = all.filter(
      (node) =>
        node.role === role &&
        node.name === name &&
        (text === undefined || textOf(node) === text)
    );
    return fits.length === 1 ? fits[0] : undefined;
  };
  for (const [index, element] of pressed.entries()) {
    // Stryker disable next-line ConditionalExpression: every node of a read has a role, so one with none fits no node either way
    if (element.role === null) continue;
    const node = only(element);
    if (!node) continue;
    // A look-alike the read had before the page added the pressed element
    // sits outside an element above it that the read lists once.
    const above = new Set(
      before.getAncestorsOf(node.ref).map(({ ref }) => ref)
    );
    const inPlace = pressed.slice(index + 1).every((outer) => {
      const found =
        // Stryker disable next-line ConditionalExpression: every node of a read has a role, so one with none fits no node either way
        outer.role === null ? undefined : only(outer);
      return !found || above.has(found.ref);
    });
    if (inPlace) return snapshotRef(node.ref);
  }
  return undefined;
}

/**
 * The ref, in a snapshot's tree, of the element a report names; undefined
 * when it is not known for certain.
 *
 * Playwright's recorder gives each report its own picture of the page, taken
 * at the moment of the Interaction and numbered by itself: a picture of the
 * one document the input was given to. For an input the gate held, the
 * snapshot taken just before it shows the same page, so the target is the
 * node at the same place in both, in a document the report's selector allows
 * and whose top level is the picture's. It is taken only when the two nodes
 * agree on role and name, and only when one document has it: a ref is
 * trusted, so the element of another document that looks like the target is
 * never written in its place. A report with no picture, as of an assertion,
 * may carry the recorder's own ref for the element instead: it is taken
 * when the snapshot lists it.
 */
export function locateTarget(
  before: StructuralTree,
  report: InteractionReport
): SnapshotRef | undefined {
  const { target, snapshotTarget, pressed } = report;
  if (pressed) return pressedIn(before, pressed);
  // The recorder's own ref needs no matching: it names the element in
  // every snapshot of the page that lists it.
  if (snapshotTarget)
    return before.hasNode(snapshotTarget) ? snapshotTarget : undefined;
  if (!target) return undefined;
  // A factory of its own: the picture is read only here.
  const picture = StructuralTree.fromAriaSnapshotYaml(
    target.tree,
    new SyntheticAriaRefFactory()
  );
  const ref = namedInPicture(picture, target);
  if (!ref) return undefined;
  // It is a ref of the picture: its node is there, and so is the way to it.
  const path = pathTo(picture.getRootNodes(), ref)!;
  const named = picture.getNode(ref)!;
  const found = scopesFor(before, report.selector).flatMap((scope) => {
    if (!fitsScope(picture.getRootNodes(), scope.roots)) return [];
    let level = scope.roots;
    let at: StructuralNode | undefined;
    for (const index of path) {
      at = level[index];
      if (!at) break;
      level = nodes(at);
    }
    return at?.role === named.role && at.name === named.name
      ? [snapshotRef(at.ref)]
      : [];
  });
  // Two frames that both have it: which one the input was given to cannot
  // be told.
  return found.length === 1 ? found[0] : undefined;
}
