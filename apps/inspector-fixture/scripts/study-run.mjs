// pnpm study:run arm1 [run options and files]: runs the goal suite's own
// pnpm script as it is, then appends that run's totals, read as the
// baselines read them (study-report.mjs), to the stage's append-only log,
// so every run and every model call made during a repair is counted. This
// branch holds the goal suite alone (study/v4/README.md on study/v4/baseline).
import { spawnSync } from "node:child_process";
import console from "node:console";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

import { runTotals } from "./study-report.mjs";

const here = fileURLToPath(new URL("..", import.meta.url));
/** The stage this log belongs to: one file per stage, never rewritten. */
const STAGE = "v4/stage-1/goals";
const LOG = join(here, `study/${STAGE}/runs.jsonl`);
const SCRIPTS = { arm1: "test:goals" };

const [arm, ...args] = process.argv.slice(2);
if (!SCRIPTS[arm]) {
  console.error("usage: pnpm study:run arm1 [run options]");
  process.exit(2);
}
const git = (...a) =>
  spawnSync("git", a, { cwd: here, encoding: "utf8" }).stdout.trim();
const at = new Date();
// Each run its own report, so an earlier run's is never read as this one's.
const output = join(".e2e/study-run", arm, at.toISOString().replace(/:/g, "-"));
const reportPath = join(here, output, "report.json");
const started = performance.now();
const { status } = spawnSync(
  "pnpm",
  [
    "run",
    SCRIPTS[arm],
    "--output",
    output,
    ...args,
  ],
  { cwd: here, stdio: "inherit" }
);
const wallMs = Math.round(performance.now() - started);

const written = existsSync(reportPath)
  ? JSON.parse(readFileSync(reportPath, "utf8"))
  : undefined;
const report = written?.run;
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
  status: report?.status ?? "no report",
  tests: totals?.tests ?? null,
  passed: totals?.passed ?? null,
  failed: results
    ? results.filter((r) => ["failed", "timed-out"].includes(r.status)).length
    : null,
  // Selected, then skipped by the test itself, such as a set-aside test.
  skipped: results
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
