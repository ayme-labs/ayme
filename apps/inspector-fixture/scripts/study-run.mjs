// pnpm study:run <arm2|pw> [run options and files]: runs the arm's
// own pnpm script as it is, then appends that run's totals, read as the
// baselines read them (study-report.mjs), to the stage's append-only log,
// so every run and every model call made during a repair is counted. The pw
// arm, the Playwright suite, adds a JSON report and logs its counts, and
// leaves out the Playwright-only specs (SPEC_ONLY), so every arm runs the
// one test list check-goal-mirror.mjs holds. This branch holds no goal suite
// (study/v4/README.md on study/v4/baseline).
import { spawnSync } from "node:child_process";
import console from "node:console";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

import { SPEC_ONLY } from "./check-goal-mirror.mjs";
import { runTotals } from "./study-report.mjs";

const here = fileURLToPath(new URL("..", import.meta.url));
/** The stage this log belongs to: one file per stage, never rewritten. */
const STAGE = "v4/stage-1/pom";
const LOG = join(here, `study/${STAGE}/runs.jsonl`);
const SCRIPTS = { arm2: "e2e", pw: "test:e2e" };

const [arm, ...args] = process.argv.slice(2);
if (!SCRIPTS[arm]) {
  console.error("usage: pnpm study:run <arm2|pw> [run options]");
  process.exit(2);
}
const git = (...a) =>
  spawnSync("git", a, { cwd: here, encoding: "utf8" }).stdout.trim();
const at = new Date();
// Each run its own report, so an earlier run's is never read as this one's.
const output = join(".e2e/study-run", arm, at.toISOString().replace(/:/g, "-"));
const reportPath = join(here, output, "report.json");
const pw = arm === "pw";
// Playwright skips the tests of the files this lists (--test-list-invert), by
// path under the config's testDir, tests/.
const specOnly = join(here, ".e2e/study-run/pw/spec-only.txt");
if (pw) {
  mkdirSync(join(here, ".e2e/study-run/pw"), { recursive: true });
  writeFileSync(
    specOnly,
    [...SPEC_ONLY.keys()].map((spec) => `${spec}\n`).join("")
  );
}
const started = performance.now();
const { status } = spawnSync(
  "pnpm",
  [
    "run",
    SCRIPTS[arm],
    "--output",
    output,
    // The last --reporter wins, so the script's list output stays.
    ...(pw ? ["--reporter=list,json", "--test-list-invert", specOnly] : []),
    ...args,
  ],
  {
    cwd: here,
    stdio: "inherit",
    env: pw
      ? { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: reportPath }
      : process.env,
  }
);
const wallMs = Math.round(performance.now() - started);

const written = existsSync(reportPath)
  ? JSON.parse(readFileSync(reportPath, "utf8"))
  : undefined;
// Playwright's report counts its tests by outcome; e2e's lists each result.
const stats = pw ? written?.stats : undefined;
const report = pw ? undefined : written?.run;
// The tests this run selected: e2e lists the others as skipped too.
const results = report?.results.filter((r) => r.selected !== false);
const totals = results ? runTotals(results) : undefined;
const entry = {
  at: at.toISOString(),
  arm,
  args,
  commit: git("rev-parse", "HEAD"),
  // What the run ran with that is not in `commit`.
  uncommitted: git("status", "--porcelain", "--", ".")
    .split("\n")
    .filter(Boolean),
  exitCode: status,
  status: stats
    ? written.errors?.length
      ? "error"
      : stats.unexpected
        ? "failed"
        : "passed"
    : (report?.status ?? "no report"),
  tests: stats
    ? stats.expected + stats.unexpected + stats.flaky + stats.skipped
    : (totals?.tests ?? null),
  passed: stats ? stats.expected + stats.flaky : (totals?.passed ?? null),
  failed: stats
    ? stats.unexpected
    : results
      ? results.filter((r) => ["failed", "timed-out"].includes(r.status)).length
      : null,
  // Selected, then skipped by the test itself, such as a set-aside test.
  skipped: stats
    ? stats.skipped
    : results
      ? results.filter((r) => r.status === "skipped").length
      : null,
  goalSteps: totals?.steps ?? null,
  replayed: totals?.replayed ?? null,
  reachedModel: totals?.reachedModel ?? null,
  modelCalls: totals?.modelCalls ?? null,
  tokens: totals?.tokens ?? null,
  estimatedCostUsd:
    report?.usage?.estimatedCostUsd ?? (totals?.modelCalls === 0 ? 0 : null),
  wallMs,
  report: join(output, "report.json"),
};
mkdirSync(join(here, `study/${STAGE}`), { recursive: true });
appendFileSync(LOG, `${JSON.stringify(entry)}\n`);
console.log(
  `\nstudy:run ${arm}: ${entry.passed}/${entry.tests} passed, ${entry.reachedModel ?? "?"} goal steps reached the model, $${entry.estimatedCostUsd ?? "?"}; logged to study/${STAGE}/runs.jsonl`
);
process.exit(status ?? 1);
