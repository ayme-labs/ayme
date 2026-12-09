// Fails when two suites hold other test titles, by file and by count:
// - a goal file (tests/goals/<name>.goal.ts) and its e2e twin
//   (tests/<name>.e2e.ts); each has the other;
// - a Playwright spec (tests/<name>.spec.ts) and its e2e twin; SPEC_ONLY
//   names the specs with no twin.
// So the e2e, goal and Playwright suites, SPEC_ONLY aside, hold one list of
// test titles. Titles are all a goal file shares with its twin: it reads the
// panel its own way (check-goal-suite.mjs).
import console from "node:console";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import ts from "typescript";

const isFunction = (node) =>
  node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** Every file under `dir` ending with `suffix`, as the runner finds them: no dot directories, no symlinks. */
function walk(dir, suffix) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path, suffix);
    return entry.name.endsWith(suffix) ? [path] : [];
  });
}

/** Where two files' titles differ, by count, as problems. */
function compareTitles(a, aTitles, b, bTitles) {
  const problems = [];
  // Counted, so a title twice in one file needs it twice in the other.
  const count = (titles, title) => titles.filter((t) => t === title).length;
  for (const title of new Set([...aTitles, ...bTitles])) {
    const [inA, inB] = [count(aTitles, title), count(bTitles, title)];
    if (inA > inB) problems.push(`${a} has "${title}", and ${b} does not`);
    if (inB > inA) problems.push(`${b} has "${title}", and ${a} does not`);
  }
  return problems;
}

/** Each goal file's test titles against its e2e twin's, under `root`/tests. */
export function check({
  root = fileURLToPath(new URL("..", import.meta.url)),
  read = (path) => readFileSync(path, "utf8"),
} = {}) {
  const tests = join(root, "tests");
  const goalDir = join(tests, "goals");
  const problems = [];
  const goalPaths = walk(goalDir, ".goal.ts");
  const twinPaths = walk(tests, ".e2e.ts").filter(
    (path) => !path.startsWith(goalDir + sep)
  );
  const twinOf = (goal) =>
    join(tests, relative(goalDir, goal).replace(/\.goal\.ts$/, ".e2e.ts"));
  if (goalPaths.length === 0) problems.push(`no goal files under ${goalDir}`);
  for (const goal of goalPaths) {
    const twin = twinOf(goal);
    if (!twinPaths.includes(twin)) {
      problems.push(
        `${relative(tests, goal)}: no twin at ${relative(tests, twin)}`
      );
      continue;
    }
    problems.push(
      ...compareTitles(
        relative(tests, goal),
        testTitles(goal, read(goal)),
        relative(tests, twin),
        testTitles(twin, read(twin))
      )
    );
  }
  for (const path of twinPaths.filter(
    (p) => !goalPaths.map(twinOf).includes(p)
  ))
    problems.push(`${relative(tests, path)}: has no goal file`);
  return { problems };
}

/**
 * The Playwright specs with no e2e twin, and why: they need Playwright
 * itself or control of time (docs/testing.md, "E2E").
 */
export const SPEC_ONLY = new Map([
  [
    "publication.spec.ts",
    "its unavailable-tool test holds the published tool by reference, with Playwright's evaluateHandle; its Peek test needs a page with a Peek and a WebMCP driver together, which no test of the shared suite has",
  ],
  ["twoHosts.spec.ts", "it drives ayme's Playwright integration itself"],
]);

/** The titles of the tests `text` registers, its describes left out. */
function testTitles(path, text) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const titles = [];
  (function visit(node) {
    const callee = ts.isCallExpression(node) && node.expression;
    const [title] = callee ? node.arguments : [];
    const name = !callee
      ? undefined
      : ts.isPropertyAccessExpression(callee)
        ? ts.isIdentifier(callee.expression) && callee.name.text
        : ts.isIdentifier(callee) &&
          (callee.text === "describe" ? "describe" : "test");
    const registers =
      ["test", "skip", "only", "describe"].includes(name) &&
      title &&
      ts.isStringLiteralLike(title) &&
      isFunction(node.arguments.at(-1));
    if (registers && name !== "describe") titles.push(title.text);
    else ts.forEachChild(node, visit);
  })(file);
  return titles;
}

/** Each Playwright spec's test titles against its e2e twin's, under `root`/tests. */
export function checkSpecs({
  root = fileURLToPath(new URL("..", import.meta.url)),
  read = (path) => readFileSync(path, "utf8"),
  specOnly = SPEC_ONLY,
} = {}) {
  const tests = join(root, "tests");
  // By path under tests/, as the runners find them.
  const named = (suffix) =>
    walk(tests, suffix).map((path) =>
      relative(tests, path).slice(0, -suffix.length)
    );
  const specs = named(".spec.ts");
  const twins = named(".e2e.ts");
  const problems = [];
  for (const name of new Set([...specs, ...twins])) {
    const [spec, twin] = [`${name}.spec.ts`, `${name}.e2e.ts`];
    if (specOnly.has(spec)) {
      if (twins.includes(name))
        problems.push(`${spec} is in SPEC_ONLY, and has a twin`);
      continue;
    }
    if (!specs.includes(name) || !twins.includes(name)) {
      problems.push(`${specs.includes(name) ? spec : twin} has no twin`);
      continue;
    }
    const [a, b] = [spec, twin].map((f) => testTitles(f, read(join(tests, f))));
    problems.push(...compareTitles(spec, a, twin, b));
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = [...check().problems, ...checkSpecs()];
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exit(1);
  }
  const twins = walk(
    fileURLToPath(new URL("../tests", import.meta.url)),
    ".e2e.ts"
  );
  const count = twins.flatMap((path) =>
    testTitles(path, readFileSync(path, "utf8"))
  ).length;
  console.log(
    `The goal files and the Playwright specs, SPEC_ONLY aside, hold their e2e twins' test titles: ${count} tests in each suite.`
  );
}
