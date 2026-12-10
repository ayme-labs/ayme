import type { Interaction } from "@ayme-dev/ayme/inspector";
import { rootTargetPath } from "@ayme-dev/ayme/inspector";

import { actionSignature } from "../../page-model/infrastructure";
import { buildPageModel, indexMembers } from "../../page-model/domain";
import {
  inspectorClient,
  type InspectorClient,
} from "../../shared/infrastructure";

/**
 * The Page Object member each Interaction acted on: the one member whose
 * locator it names, read from the registry as it is now, so a member a Run
 * added, such as a new item, is named too. The page has changed since the
 * Interaction, so a member found by its place in a collection, such as
 * `items[1]` or the one a `last()` locator names now, may not be the element
 * it acted on: such an Interaction, and one whose locator several members
 * share, keeps its locator.
 */
export async function interactionMembers(
  interactions: readonly Interaction[],
  client: InspectorClient = inspectorClient()
): Promise<(string | undefined)[]> {
  if (interactions.every(({ locator }) => locator === undefined))
    return interactions.map(() => undefined);
  let targets: Awaited<ReturnType<InspectorClient["look"]>>["targets"] = [];
  try {
    targets = (await client.look()).targets;
  } catch {
    // Without the look's targets, Interactions keep their locators.
  }
  const members = indexMembers(
    buildPageModel(
      client.current().pageObjects,
      new Set(),
      [],
      actionSignature
    ),
    rootTargetPath
  );
  return interactions.map(({ locator }) => {
    if (locator === undefined) return undefined;
    const named = new Set(
      targets
        .filter((target) => target.locator === locator)
        .flatMap(({ path }) => members.member(path)?.path ?? [])
    );
    const [member] = named;
    return named.size === 1 && !inCollection(member!) ? member : undefined;
  });
}

/** Whether a member path goes through a collection's element, e.g. `ListPage.items[1].rename`. */
const inCollection = (path: string) => /\[\d+\]/.test(path);
