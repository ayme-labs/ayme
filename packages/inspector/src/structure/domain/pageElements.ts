import type { InspectorElement } from "@ayme-dev/ayme/inspector";

import type { MemberIndex } from "../../page-model/domain";

/**
 * An element of the Inspector's latest look, with the Page Object members it
 * is, so a member's items and a Run's member can be found on the page.
 */
export type PageElement = InspectorElement & {
  /**
   * The members' paths, in the registry's order: e.g. both
   * "ListPage.items[1]" and "ListPage.entries[1]" when two collections hold
   * the element. A Page Object's root is the Page Object.
   */
  readonly members: readonly string[];
};

/** The `elements` of a look, each with the members its ref is the element of. */
export function pageElements(
  elements: readonly InspectorElement[],
  /** The registry targets' paths whose element each ref is, by ref. */
  targetsByRef: ReadonlyMap<string, readonly string[]>,
  /** The page model's members, which the targets are. */
  index: MemberIndex
): readonly PageElement[] {
  return elements.map((element) => {
    const members = new Set(
      // Stryker disable next-line ArrayDeclaration: a made-up target is no member the index has, so it is dropped either way.
      (targetsByRef.get(element.ref) ?? []).flatMap(
        (target) => index.member(target)?.path ?? []
      )
    );
    return { ...element, members: [...members] };
  });
}
