// Copies the InjectedScript artifact that Playwright generates from the
// ayme-labs/playwright commit below into build/generated, where the in-page
// module's build reads it (build/pinnedAriaSnapshot.ts), and prints the size
// and hash the build checks.
//
// To move to another commit: change `playwrightCommit` here and in
// THIRD_PARTY_NOTICES.txt, run `pnpm --filter @ayme-dev/ayme sync:injected`,
// review the diff of build/generated/injectedScriptSource.ts, then set
// expectedBytes and expectedSha256 in build/pinnedAriaSnapshot.ts to the
// printed values. The build refuses an artifact whose values differ, so those
// two values say that someone read it. Then run
// src/in-page/page/ariaStates.integration.test.ts: it fails when the new capture
// writes a state core's tree drops.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

// A commit of the fork, not a branch: a branch moves, and a commit keeps the
// artifact's bytes the same for every checkout.
const playwrightCommit = "b25d782e3fbdf21abdae60e974e49b78ca07e828";

const response = await fetch(
  `https://raw.githubusercontent.com/ayme-labs/playwright/${playwrightCommit}/packages/playwright-core/src/generated/injectedScriptSource.ts`
);
if (!response.ok) throw new Error(`Fetching the artifact: ${response.status}`);
const artifact = Buffer.from(await response.arrayBuffer());
writeFileSync(
  new URL("../build/generated/injectedScriptSource.ts", import.meta.url),
  artifact
);
console.log(
  `InjectedScript: ${artifact.byteLength} bytes, sha256 ${createHash("sha256").update(artifact).digest("hex")}`
);
