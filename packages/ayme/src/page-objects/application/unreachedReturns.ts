import {
  compiledAncestry,
  compiledManifestOf,
  isCompiledPom,
} from "./compiledPoms";
import { reachableClasses } from "./pomRegistry";

/** An action that returns a Page Object whose tools never exist. */
export type UnreachedReturn = {
  /** The action's tool, e.g. `ProjectsPage.openNewProjectDialog`. */
  action: string;
  /** The class it returns, which nothing listed reaches. */
  className: string;
};

/**
 * The actions of the classes `listed` reach that return a Page Object of a
 * class none of them reaches. A returned class that a reached one extends
 * counts as reached, since the instance may be of the subclass, as when a
 * page's action returns the base class of every page. A listed class that
 * was not compiled is left to its registration, which refuses it.
 */
export function unreachedReturns(listed: readonly object[]): UnreachedReturn[] {
  const reached = new Set<string>();
  const returned = new Map<string, readonly string[]>();
  for (const PomClass of listed) {
    if (!isCompiledPom(PomClass)) continue;
    for (const component of reachableClasses(compiledManifestOf(PomClass))) {
      for (const name of compiledAncestry(PomClass, component))
        reached.add(name);
      for (const { toolName, returnPoms } of component.tools)
        if (returnPoms) returned.set(toolName, returnPoms);
    }
  }
  return [...returned].flatMap(([action, classNames]) =>
    classNames
      .filter((className) => !reached.has(className))
      .map((className) => ({ action, className }))
  );
}
