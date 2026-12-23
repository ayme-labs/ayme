import { splitMemberPath } from "@ayme-dev/ayme/inspector";

import type { ChildRun, Run } from "./run";
import { runIsOnMember } from "../../structure/domain";
import type { Selection } from "../../navigation/domain";

/** Which runs belong to the selection, and what Runs calls that scope. */
export type RunScope = {
  /**
   * "This page", "This object", "This tool", or a pinned child's name, so a
   * page showing its parent still says Runs lists only that child's runs.
   */
  label: string;
  /** Whether a top-level Run, or any Run nested under it, belongs to it. */
  includes: (run: Run) => boolean;
};

/** Whether one Run belongs to the selection. */
type Includes = (run: ChildRun) => boolean;

/**
 * The runs of the selection: on the page, every run; on a Page Object, the
 * runs on it or on the objects inside it; on a Page Object Model, the runs of
 * its actions; on a member, the runs on it or whose Interactions acted on it;
 * on a tool, that tool's runs. A tree of Runs belongs to the selection when
 * its top-level Run or any Run nested under it does.
 *
 * @param within the paths of the object or member at a path and of
 *   everything inside it.
 */
export function runScope(
  selection: Selection,
  within: (path: string) => ReadonlySet<string>
): RunScope {
  const { label, includes } = runScopeOf(selection, within);
  const inTree = (run: ChildRun): boolean =>
    includes(run) || run.children.some(inTree);
  return { label, includes: inTree };
}

/** The selection's scope, for one Run on its own. */
function runScopeOf(
  selection: Selection,
  within: (path: string) => ReadonlySet<string>
): { label: RunScope["label"]; includes: Includes } {
  const isOn = (paths: ReadonlySet<string>, run: ChildRun) =>
    run.objectPath !== undefined
      ? paths.has(run.objectPath)
      : run.className !== undefined &&
        [...within(run.className)].some((path) => paths.has(path));
  switch (selection.kind) {
    case "page":
      return { label: "This page", includes: () => true };
    case "object": {
      const paths = within(selection.path);
      return {
        label: "This object",
        includes: (run) => isOn(paths, run),
      };
    }
    case "model":
      return {
        label: "This object",
        includes: (run) => run.className === selection.className,
      };
    case "member": {
      const paths = within(selection.path);
      return {
        label: splitMemberPath(selection.path).member,
        includes: (run) =>
          runIsOnMember(paths, {
            objectPath: run.objectPath,
            interactionMembers: run.interactions.map(({ member }) => member),
          }),
      };
    }
    case "tool":
      return {
        label: "This tool",
        includes: (run) => run.toolName === selection.name,
      };
  }
}
