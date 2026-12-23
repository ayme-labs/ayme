import type { PageElement } from "./pageElements";

/**
 * Whether a member still resolves on the page: one of its elements is that
 * member, one of its items, or inside it.
 *
 * @param within the paths of the member and of everything inside it.
 */
export function memberResolves(
  elements: readonly PageElement[],
  within: ReadonlySet<string>
) {
  return elements.some(({ members }) =>
    members.some((member) => within.has(member))
  );
}

/** What a run says about where it acted, for scoping it to a member. */
export type RunPlace = {
  /** The Page Object it ran on, e.g. "ListPage.items[1]". */
  objectPath?: string;
  /** The members its Interactions acted on, e.g. "ListPage.addItemButton". */
  interactionMembers?: readonly (string | undefined)[];
};

/**
 * Whether a run belongs to a member selection: it ran on the member (or on
 * one of a collection member's items), or one of its Interactions acted on the
 * member.
 *
 * @param within the paths of the member and of everything inside it.
 */
export function runIsOnMember(within: ReadonlySet<string>, run: RunPlace) {
  const inside = (path: string | undefined) =>
    path !== undefined && within.has(path);
  return inside(run.objectPath) || (run.interactionMembers ?? []).some(inside);
}
