// Fails when two suites hold other test titles, by file and by count:
// - a goal file (tests/goals/<name>.goal.ts) and its e2e twin
//   (tests/<name>.e2e.ts), by title path, describes included; each has the
//   other;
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

/** Where two files' titles differ, by count, as problems; `show` prints one. */
function compareTitles(a, aTitles, b, bTitles, show = (title) => title) {
  const problems = [];
  // Counted, so a title twice in one file needs it twice in the other.
  const count = (titles, title) => titles.filter((t) => t === title).length;
  for (const title of new Set([...aTitles, ...bTitles])) {
    const [inA, inB] = [count(aTitles, title), count(bTitles, title)];
    if (inA > inB)
      problems.push(`${a} has "${show(title)}", and ${b} does not`);
    if (inB > inA)
      problems.push(`${b} has "${show(title)}", and ${a} does not`);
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
    const [goalTitles, twinTitles] = [goal, twin].map((path) => {
      const unreadable = [];
      const titles = testTitles(path, read(path), { paths: true, unreadable });
      for (const line of unreadable)
        problems.push(
          `${relative(tests, path)}:${line}: a test or describe whose title cannot be read`
        );
      return titles;
    });
    problems.push(
      ...compareTitles(
        relative(tests, goal),
        goalTitles,
        relative(tests, twin),
        twinTitles,
        (title) => JSON.parse(title).join(" › ")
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

/**
 * The titles of the tests `text` registers, or with `paths` their title
 * paths: the titles of the describes around a test and its own, as a JSON
 * array, so a title holding " › " is still one segment. A goal's recording
 * is keyed by the whole path, so a goal test moved out of its describe is
 * another test. A title is a string literal, a `const` of the file bound
 * to one, or a template literal of those; with `paths`, a registration with
 * any other title is in `unreadable`, by line: its path cannot be read.
 */
function testTitles(path, text, { paths = false, unreadable = [] } = {}) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const titles = [];
  /** The file's top-level `const` names bound to a string or a number. */
  const constants = new Map();
  for (const statement of file.statements)
    if (
      ts.isVariableStatement(statement) &&
      statement.declarationList.flags & ts.NodeFlags.Const
    )
      for (const d of statement.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer)
          constants.set(d.name.text, d.initializer);
  /** The title `node` reads as, or undefined when it cannot be read. */
  const titleOf = (node, seen = new Set()) => {
    if (!node) return undefined;
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node))
      return node.text;
    if (
      ts.isIdentifier(node) &&
      constants.has(node.text) &&
      !seen.has(node.text)
    )
      return titleOf(constants.get(node.text), new Set([...seen, node.text]));
    if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      for (const span of node.templateSpans) {
        const part = titleOf(span.expression, seen);
        if (part === undefined) return undefined;
        text += part + span.literal.text;
      }
      return text;
    }
    return undefined;
  };
  /** The names of a callee: `test`, `test.describe`, `describe.skip`. */
  const names = (e) =>
    ts.isIdentifier(e)
      ? [e.text]
      : ts.isPropertyAccessExpression(e)
        ? [...names(e.expression), e.name.text]
        : [];
  (function visit(node, describes) {
    const callee = ts.isCallExpression(node) && node.expression;
    const [title] = callee ? node.arguments : [];
    const chain = callee ? names(callee) : [];
    // `describe` anywhere in the chain is a describe; any other name, or
    // one of them with `.skip` or `.only`, registers a test.
    const kind =
      chain.length === 0
        ? undefined
        : chain.includes("describe")
          ? "describe"
          : chain.length === 1 || ["skip", "only"].includes(chain.at(-1))
            ? "test"
            : undefined;
    const read = titleOf(title);
    const registers =
      kind && read !== undefined && isFunction(node.arguments.at(-1));
    if (
      paths &&
      kind &&
      !registers &&
      node.arguments.length >= 2 &&
      isFunction(node.arguments.at(-1))
    )
      unreadable.push(
        file.getLineAndCharacterOfPosition(node.getStart()).line + 1
      );
    if (registers && kind === "test")
      titles.push(paths ? JSON.stringify([...describes, read]) : read);
    else if (registers)
      ts.forEachChild(node.arguments.at(-1), (child) =>
        visit(child, [...describes, read])
      );
    else ts.forEachChild(node, (child) => visit(child, describes));
  })(file, []);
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
    `The goal files hold their e2e twins' test title paths, and the Playwright specs, SPEC_ONLY aside, their titles: ${count} tests in each suite.`
  );
}
