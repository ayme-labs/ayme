// Fails when a goal file (tests/goals/**/*.goal.ts):
// - imports from tests/e2e/pom/: the goal suite reads the panel with its own
//   locators and pays for its own repairs (study/v4/README.md);
// - reads agent.assert, agent.waitFor or agent.extract, through any binding
//   of the agent: its checks are locators with expect, never a model's
//   judgement (study/v4/README.md);
// - has a test with a goal (a call of agent.act, through any binding) that
//   does not end with `await confirmGoalRecordings(browser);`, the one
//   tests/e2e/fixtures.ts exports, or returns before it: e2e saves a goal's
//   recording only once a later check it counts passes (confirmGoalRecordings
//   in tests/e2e/fixtures.ts).
// It resolves names with the TypeScript checker, so an alias, a destructured
// member, an element access or a local function of the same name counts as
// what it is.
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

/** The names of a callee: `test`, `test.describe`, `describe.skip`. */
const names = (e) =>
  ts.isIdentifier(e)
    ? [e.text]
    : ts.isPropertyAccessExpression(e)
      ? [...names(e.expression), e.name.text]
      : [];

/**
 * A test or describe registration, whatever its title: its function. A
 * registration is a call statement whose last argument is a function, on a
 * name (`test`, `connected`) or a `.describe`, `.skip` or `.only` of one.
 */
function registered(statement) {
  if (!ts.isExpressionStatement(statement)) return undefined;
  const call = statement.expression;
  if (!ts.isCallExpression(call)) return undefined;
  const chain = names(call.expression);
  const fn = call.arguments.at(-1);
  if (
    call.arguments.length < 2 ||
    !isFunction(fn) ||
    !(
      chain.length === 1 ||
      ["describe", "skip", "only"].includes(chain.at(-1) ?? "")
    )
  )
    return undefined;
  return fn;
}

/** The problems of the goal files under `root`/tests/goals. */
export function check({
  root = fileURLToPath(new URL("..", import.meta.url)),
  read = (path) => readFileSync(path, "utf8"),
  paths = walk(join(root, "tests", "goals"), ".goal.ts"),
} = {}) {
  const tests = join(root, "tests");
  const pom = join(tests, "e2e", "pom");
  const fixtures = join(tests, "e2e", "fixtures.ts");
  const problems = [];
  if (paths.length === 0) {
    problems.push(`no goal files under ${tests}/goals`);
    return problems;
  }

  const config = ts.getParsedCommandLineOfConfigFile(
    join(root, "tsconfig.json"),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) =>
        problems.push(ts.flattenDiagnosticMessageText(d.messageText, "\n")),
    }
  );
  if (!config) return problems;
  const own = new Set(paths);
  const host = ts.createCompilerHost(config.options, true);
  const library = host.getSourceFile;
  host.getSourceFile = (path, version, ...rest) =>
    own.has(path)
      ? ts.createSourceFile(path, read(path), version, true)
      : library(path, version, ...rest);
  host.fileExists = (
    (exists) => (path) =>
      own.has(path) || exists(path)
  )(host.fileExists);
  const program = ts.createProgram([...own], config.options, host);
  const checker = program.getTypeChecker();

  /** `symbol`, through import aliases. */
  const target = (symbol) =>
    symbol && symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  /** Whether `symbol` is a member of e2e's Agent named one of `names`. */
  const agentMember = (symbol, names) =>
    target(symbol)?.declarations?.some(
      (d) =>
        names.has(d.name?.getText?.() ?? "") &&
        ts.isInterfaceDeclaration(d.parent) &&
        d.parent.name.text === "Agent" &&
        d.getSourceFile().fileName.includes(`${sep}@e2e-dev${sep}core${sep}`)
    );
  /** Whether `call` calls the Agent's act, by whatever name. */
  const isGoal = (node) =>
    ts.isCallExpression(node) &&
    agentMember(
      checker.getResolvedSignature(node)?.declaration?.symbol ??
        checker.getSymbolAtLocation(node.expression),
      new Set(["act"])
    );
  /** Whether `statement` is `await confirmGoalRecordings(browser);` of the shared fixtures. */
  const confirms = (statement) => {
    if (statement.getText().replace(/\s+/g, " ") !== CONFIRM) return false;
    const call = statement.expression.expression;
    const declared = target(checker.getSymbolAtLocation(call.expression));
    return Boolean(
      declared?.declarations?.some(
        (d) =>
          resolve(d.getSourceFile().fileName) === fixtures &&
          ts.isFunctionDeclaration(d)
      )
    );
  };

  for (const path of paths) {
    const file = program.getSourceFile(path);
    if (!file) {
      problems.push(`${relative(tests, path)}: does not load`);
      continue;
    }
    for (const d of program.getSyntacticDiagnostics(file))
      problems.push(
        `${relative(tests, path)}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`
      );
    const where = (node) =>
      `${relative(tests, path)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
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
        const to = specifier.startsWith(".")
          ? resolve(dirname(path), specifier)
          : specifier;
        if (to === pom || to.startsWith(pom + sep))
          problems.push(
            `${where(node)}: imports ${specifier}, the Page Object suite's Page Objects`
          );
      }
      // A name that reads an agentic check: `agent.assert`, `a.waitFor`
      // after `const a = agent`, `agent["extract"]`, `{ assert } = agent`.
      const name = ts.isPropertyAccessExpression(node)
        ? node.name
        : ts.isElementAccessExpression(node)
          ? node.argumentExpression
          : ts.isBindingElement(node)
            ? (node.propertyName ?? node.name)
            : undefined;
      // A destructured name's symbol is the local one: its member is the
      // pattern's type's property of that name.
      const symbol =
        name && ts.isBindingElement(node)
          ? ts.isIdentifier(name)
            ? checker.getTypeAtLocation(node.parent).getProperty(name.text)
            : undefined
          : name && checker.getSymbolAtLocation(name);
      if (
        name &&
        (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) &&
        agentMember(symbol, AGENTIC)
      )
        problems.push(
          `${where(node)}: reads agent.${name.text}, an agentic check`
        );
      // A call of an agentic check, however its callee is written:
      // `agent[method](…)` with `const method = "assert"`, a destructured
      // `{ "assert": check }`.
      const called =
        ts.isCallExpression(node) &&
        target(checker.getResolvedSignature(node)?.declaration?.symbol);
      if (called && agentMember(called, AGENTIC))
        problems.push(
          `${where(node)}: reads agent.${called.name}, an agentic check`
        );
      ts.forEachChild(node, visit);
    })(file);

    // Every test with a goal ends with confirmGoalRecordings; a test with
    // none has no recording to save.
    (function visit(node) {
      const fn = ts.isStatement(node) && registered(node);
      if (!fn) return ts.forEachChild(node, visit);
      // An expression body has no last statement to confirm its goals.
      if (!ts.isBlock(fn.body)) {
        if (has(fn.body, isGoal))
          problems.push(
            `${where(node)}: its goals need a block body whose last statement is ${CONFIRM}`
          );
        return;
      }
      const body = fn.body.statements;
      if (body.some(registered)) return ts.forEachChild(fn.body, visit);
      if (!has(fn.body, isGoal)) return;
      // The test's own returns, not those of a function inside it.
      const returns = (function own(n) {
        if (ts.isReturnStatement(n)) return true;
        if (ts.isFunctionLike(n)) return false;
        return Boolean(ts.forEachChild(n, (c) => own(c) || undefined));
      })(fn.body);
      const last = body.at(-1);
      if (!last || !confirms(last) || returns)
        problems.push(
          `${where(node)}: its last statement must be ${CONFIRM}, of ../e2e/fixtures, with no return before it`
        );
    })(file);
  }
  // A call reported by its name and by its signature is one problem.
  return [...new Set(problems)];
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
