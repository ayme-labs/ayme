// Generates the InjectedScript artifact, as Playwright's own build does, from
// the microsoft/playwright commit below with
// build/generated/injectedScriptSource.patch applied, into build/generated,
// where the in-page module's build reads it (build/pinnedAriaSnapshot.ts), and
// prints the size and hash the build checks.
//
// To move to another commit: change `playwrightCommit` here and the commit and
// version in THIRD_PARTY_NOTICES.txt, run
// `pnpm --filter @ayme-dev/ayme sync:injected`, which stops when the patch no
// longer applies, review the diff of build/generated/injectedScriptSource.ts,
// then set expectedBytes and expectedSha256 in build/pinnedAriaSnapshot.ts to
// the printed values. The build refuses an artifact whose values differ, so
// those two values say that someone read it. Then run
// src/in-page/page/ariaStates.integration.test.ts: it fails when the new capture
// writes a state core's tree drops.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// A commit, not a branch or a tag: those can move, and a commit keeps the
// artifact's bytes the same for every checkout.
const playwrightCommit = "26a9e470a7b3c7822084b09fb7f13902c5f37b51";

const generated = new URL("../build/generated/", import.meta.url);
const temporary = mkdtempSync(join(tmpdir(), "ayme-injected-script-"));
const checkout = join(temporary, "playwright");
const tools = join(temporary, "tools");
const run = (command, args, cwd, env = process.env) =>
  execFileSync(command, args, { cwd, env, stdio: "inherit" });

try {
  run("git", ["init", "--quiet", checkout], temporary);
  run(
    "git",
    [
      "fetch",
      "--quiet",
      "--depth=1",
      "https://github.com/microsoft/playwright.git",
      playwrightCommit,
    ],
    checkout
  );
  run("git", ["checkout", "--quiet", "--detach", "FETCH_HEAD"], checkout);
  run(
    "git",
    ["apply", fileURLToPath(new URL("injectedScriptSource.patch", generated))],
    checkout
  );

  // The esbuild Playwright pins, not ayme's: another version can print the same
  // source as other bytes. It is all the generator needs, so nothing else of
  // Playwright's is installed.
  const { devDependencies } = JSON.parse(
    readFileSync(join(checkout, "package.json"), "utf8")
  );
  run(
    "npm",
    [
      "install",
      "--prefix",
      tools,
      "--no-audit",
      "--no-fund",
      `esbuild@${devDependencies.esbuild}`,
    ],
    temporary
  );
  run(process.execPath, ["utils/generate_injected.js"], checkout, {
    ...process.env,
    NODE_PATH: join(tools, "node_modules"),
  });

  const artifact = readFileSync(
    join(
      checkout,
      "packages/playwright-core/src/generated/injectedScriptSource.ts"
    )
  );
  writeFileSync(new URL("injectedScriptSource.ts", generated), artifact);
  console.log(
    `InjectedScript: ${artifact.byteLength} bytes, sha256 ${createHash("sha256").update(artifact).digest("hex")}`
  );
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
