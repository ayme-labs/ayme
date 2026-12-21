/**
 * The test Lanes: a test file's name puts it in exactly one, and each runner
 * config takes its file patterns from here, so a Lane's definition and what
 * a command runs cannot drift apart. docs/testing.md#test-lanes says what
 * each Lane runs and what it replaces; scripts/check-lanes.mjs fails on a
 * test file no Lane names.
 *
 * A file's name is one word without a dot, then its Lane's ending:
 * `plan.test.ts` is unit and `plan.integration.test.ts` is integration, while
 * `plan.rules.test.ts` is in no Lane. A free second word would let a misspelt
 * Lane pass for a unit test.
 */
export const lanes = Object.freeze({
  unit: lane("src", ".test.ts", ".test.tsx"),
  integration: lane("src", ".integration.test.ts", ".integration.test.tsx"),
  component: lane("src", ".component.test.ts", ".component.test.tsx"),
  runtime: lane("src", ".runtime.test.ts"),
  compat: lane("src", ".compat.test.ts"),
  package: lane("src", ".package.test.ts"),
  check: lane("src", ".check.test.ts"),
  e2e: lane("tests", ".spec.ts"),
  "scripted-recorder": lane("tests", ".scripted.spec.ts"),
  "e2e-port": lane("tests", ".e2e.ts"),
});

/** A Lane's files: under `root` in a workspace, ending in one of `endings`. */
function lane(root, ...endings) {
  return Object.freeze({ root, endings: Object.freeze(endings) });
}

/**
 * Workspaces whose tests are outside the Lanes: they test tooling, or
 * measure agents and labs, not the product.
 */
export const outsideTheLanes = Object.freeze([
  "packages/eslint-config/",
  "packages/test-config/",
  "apps/eval-first-install/",
  "apps/eval-formbricks/",
  "apps/lab-formbricks/",
]);

const TEST_FILE = /\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/;

/** Whether a path, by its name alone, is a test file some runner would load. */
export const isTestFile = (file) => TEST_FILE.test(file);

const WORKSPACE_FILE = /^(packages|apps)\/[^/]+\/([^/]+)\/(?:.+\/)?([^/]+)$/;

/**
 * The Lane of a test file, from its path in the repository, such as
 * `packages/cli/src/plan.test.ts`, or `undefined` when no Lane names it.
 * A `tests` folder counts in an app only: the Playwright configs are the
 * apps', so nothing would run a spec in a package.
 */
export function laneOf(file) {
  const [, kind, root, name] = WORKSPACE_FILE.exec(file) ?? [];
  if (!name || (root === "tests" && kind !== "apps")) return undefined;
  const ending = name.slice(name.indexOf("."));
  return Object.keys(lanes).find(
    (key) => lanes[key].root === root && lanes[key].endings.includes(ending)
  );
}

/**
 * The globs of the given Lanes' files, from a workspace's folder, and of
 * the other Lanes' files those globs also match, as `*.test.ts` matches
 * `*.integration.test.ts`. A Vitest config's `exclude` replaces Vitest's
 * own, so spread these after `configDefaults.exclude`.
 */
export function laneFiles(...names) {
  const files = (key) =>
    lanes[key].endings.map((ending) => ({ root: lanes[key].root, ending }));
  const glob = ({ root, ending }) => `${root}/**/*${ending}`;
  const included = names.flatMap(files);
  const alsoMatched = Object.keys(lanes)
    .filter((key) => !names.includes(key))
    .flatMap(files)
    .filter((other) =>
      included.some(
        (own) => own.root === other.root && other.ending.endsWith(own.ending)
      )
    );
  return { include: included.map(glob), exclude: alsoMatched.map(glob) };
}
