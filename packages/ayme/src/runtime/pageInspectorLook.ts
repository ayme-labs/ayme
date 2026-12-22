// The Inspector's look at a Host's page as plain data, over the stores it
// is handed: the Page-keyed twin of inspectorLook.ts, which reads the
// browser's own document, so that the ./playwright entry needs no document.
import type {
  AriaRef,
  ProjectedStructuralNode,
} from "@ayme-dev/core/structural-observation";
import type { PomRegistry } from "../page-objects/application";
import { getPomDefinitionsOf } from "../page-objects/infrastructure";
import type {
  InspectorLook,
  InspectorPageObject,
  InspectorRootedInstance,
  InspectorTarget,
  PomDefinition,
} from "../shared";

/** What a look reads of a Host's page. */
export type LookSources = {
  /** The label of the element each of `refs` names; none for one the page does not show an agent. */
  labels(refs: readonly string[]): Promise<(string | undefined)[]>;
  readonly registry: Pick<
    PomRegistry,
    "listRegisteredPomTargets" | "listRootedToolInstances"
  >;
};

/**
 * One look at a Host's page, as plain data for the Inspector contract: the
 * elements the registered Page Objects hold, each with its label, each
 * registered target named by the ref of its element, and each rooted tool's
 * item by its Page Object id and that ref.
 */
export async function lookAtInspectorStateOf({
  labels,
  registry,
}: LookSources): Promise<Omit<InspectorLook, "interactionRefs">> {
  const [targets, rooted] = await Promise.all([
    registry.listRegisteredPomTargets(),
    registry.listRootedToolInstances(),
  ]);
  const held = [
    ...new Set([
      ...targets.flatMap(({ ref, absent }) => (absent ? [] : [ref])),
      ...[...rooted.values()].flat().map(({ ref }) => ref),
    ]),
  ];
  const labelled = await labels(held);
  const shown = held.flatMap((ref, index) => {
    const label = labelled[index];
    return label === undefined ? [] : [{ ref, label }];
  });
  const refs = shown.map(({ ref }) => ref);
  // A target or instance names its element by a ref of the look, or by none.
  const inLook = new Set<string>(refs);
  const refOf = (ref: string): string | undefined =>
    inLook.has(ref) ? ref : undefined;

  const plainTargets: InspectorTarget[] = targets.map(
    ({ ref, path, locator, absent }) => {
      const named = absent ? undefined : refOf(ref);
      return {
        path,
        locator,
        ...(named === undefined ? {} : { ref: named }),
      };
    }
  );
  const targetsByRef: Record<string, string[]> = {};
  for (const target of plainTargets)
    if (target.ref !== undefined)
      targetsByRef[target.ref] = [
        ...(targetsByRef[target.ref] ?? []),
        target.path,
      ];

  const rootedInstances: Record<string, InspectorRootedInstance[]> = {};
  for (const [name, instances] of rooted)
    rootedInstances[name] = instances.map(({ id, ref, available, reason }) => {
      const named = refOf(ref);
      return {
        id,
        ...(named === undefined ? {} : { ref: named }),
        available,
        ...(reason === undefined ? {} : { reason }),
      };
    });

  return {
    projected: { roots: shown.map(elementNode) },
    refs,
    targets: plainTargets,
    targetsByRef,
    rootedInstances,
  };
}

/** An element of a look, in the shape the Inspector reads. */
const elementNode = ({ ref, label }: { ref: string; label: string }) =>
  ({
    ref: ref as AriaRef,
    prefixes: [],
    role: "generic",
    name: label,
    state: {},
    cursorPointer: false,
    properties: [],
    children: [],
    compact: false,
  }) as unknown as ProjectedStructuralNode;

/** The Page Objects registered in `registry` as plain data: no instance, and sets as lists. */
export function registeredPageObjects(
  registry: Pick<PomRegistry, "listRegisteredPoms">
): InspectorPageObject[] {
  return registry.listRegisteredPoms().map((pom) =>
    plain<InspectorPageObject>({
      id: pom.id,
      manifest: pom.manifest,
      memberObservations: pom.memberObservations,
      presentPaths: [...pom.presentPaths],
      rootMemberPaths: [...pom.rootMemberPaths],
      tools: pom.tools,
    })
  );
}

/** The Page Object Model definitions; none when they cannot be read. */
export function registeredPomDefinitions(
  registry: PomRegistry
): PomDefinition[] {
  try {
    return plain<PomDefinition[]>(getPomDefinitionsOf(registry).definitions);
  } catch (error) {
    // E.g. on an ambiguous definition.
    console.warn(
      `Could not read the page object models: ${error instanceof Error ? error.message : String(error)}`
    );
    return [];
  }
}

/**
 * Plain data: JSON's shape, so an instance, a function or an `undefined`
 * field never crosses the contract.
 */
function plain<T>(value: unknown): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
