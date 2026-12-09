// Fails when a goal file (tests/goals/**/*.goal.ts):
// - imports from tests/e2e/pom/: the goal suite reads the panel with its own
//   locators and pays for its own repairs (study/v4/README.md);
// - calls agent.assert, agent.waitFor or agent.extract: its checks are
//   locators with expect, never a model's judgement (study/v4/README.md);
// - has a test with a goal that does not end with
//   `await confirmGoalRecordings(browser);`, imported from ../e2e/fixtures,
//   or returns before it: e2e saves a goal's recording only once a later
//   check it counts passes (confirmGoalRecordings in tests/e2e/fixtures.ts).
import console from "node:console";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import ts from "typescript";

const AGENTIC = new Set(["assert", "waitFor", "extract"]);
const CONFIRM = "await confirmGoalRecordings(browser);";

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

const has = (node, test) =>
  test(node) ||
  Boolean(ts.forEachChild(node, (c) => has(c, test) || undefined));
const isFunction = (node) =>
  node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** A test or describe registration with a string title: its function. */
function registered(statement) {
  if (!ts.isExpressionStatement(statement)) return undefined;
  const call = statement.expression;
  if (!ts.isCallExpression(call)) return undefined;
  const [title] = call.arguments;
  const fn = call.arguments.at(-1);
  if (!title || !ts.isStringLiteralLike(title) || !isFunction(fn)) return;
  return ts.isBlock(fn.body) ? fn : undefined;
}

/** Whether `node` calls `agent.act`. */
const isGoal = (node) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  node.expression.name.text === "act" &&
  ts.isIdentifier(node.expression.expression) &&
  node.expression.expression.text === "agent";

/** The problems of the goal files under `root`/tests/goals. */
export function check({
  root = fileURLToPath(new URL("..", import.meta.url)),
  read = (path) => readFileSync(path, "utf8"),
  paths = walk(join(root, "tests", "goals"), ".goal.ts"),
} = {}) {
  const tests = join(root, "tests");
  const pom = join(tests, "e2e", "pom");
  const fixtures = join(tests, "e2e", "fixtures");
  const problems = [];
  if (paths.length === 0) problems.push(`no goal files under ${tests}/goals`);
  for (const path of paths) {
    const file = ts.createSourceFile(
      path,
      read(path),
      ts.ScriptTarget.Latest,
      true
    );
    const where = (node) =>
      `${relative(tests, path)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    const from = (specifier) =>
      specifier.startsWith(".") ? resolve(dirname(path), specifier) : specifier;
    let confirmImported = false;
    (function visit(node) {
      const specifier =
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
          ? node.moduleSpecifier.text
          : ts.isCallExpression(node) &&
              node.expression.kind === ts.SyntaxKind.ImportKeyword &&
              node.arguments[0] &&
              ts.isStringLiteralLike(node.arguments[0])
            ? node.arguments[0].text
            : undefined;
      if (specifier !== undefined) {
        const target = from(specifier);
        if (target === pom || target.startsWith(pom + sep))
          problems.push(
            `${where(node)}: imports ${specifier}, the Page Object suite's Page Objects`
          );
        if (
          ts.isImportDeclaration(node) &&
          target === fixtures &&
          node.importClause?.namedBindings &&
          ts.isNamedImports(node.importClause.namedBindings) &&
          node.importClause.namedBindings.elements.some(
            (e) =>
              (e.propertyName ?? e.name).text === "confirmGoalRecordings" &&
              e.name.text === "confirmGoalRecordings"
          )
        )
          confirmImported = true;
      }
      const name = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : ts.isElementAccessExpression(node) &&
            ts.isStringLiteralLike(node.argumentExpression)
          ? node.argumentExpression.text
          : undefined;
      if (
        name !== undefined &&
        AGENTIC.has(name) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "agent"
      )
        problems.push(`${where(node)}: calls agent.${name}, an agentic check`);
      ts.forEachChild(node, visit);
    })(file);

    // Every test with a goal ends with confirmGoalRecordings; a test with
    // none has no recording to save.
    let confirms = false;
    (function visit(node) {
      const fn = ts.isStatement(node) && registered(node);
      if (!fn) return ts.forEachChild(node, visit);
      const body = fn.body.statements;
      if (body.some(registered)) return ts.forEachChild(fn.body, visit);
      if (!has(fn.body, isGoal)) return;
      confirms = true;
      // The test's own returns, not those of a function inside it.
      const returns = (function own(n) {
        if (ts.isReturnStatement(n)) return true;
        if (ts.isFunctionLike(n)) return false;
        return Boolean(ts.forEachChild(n, (c) => own(c) || undefined));
      })(fn.body);
      const last = body.at(-1);
      if (!last || last.getText().replace(/\s+/g, " ") !== CONFIRM || returns)
        problems.push(
          `${where(node)}: its last statement must be ${CONFIRM}, with no return before it`
        );
    })(file);
    if (confirms && !confirmImported)
      problems.push(
        `${relative(tests, path)}: confirmGoalRecordings must be the one ../e2e/fixtures exports`
      );
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = check();
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exit(1);
  }
  console.log(
    "The goal files read the panel with their own locators, make no agentic check, and confirm their recordings."
  );
}
