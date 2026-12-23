import { RuntimeStateError } from "../shared";

/**
 * Throws for a Playwright `version` below `range`, ayme's peer range: npm can
 * be told to install one all the same, and on it a declared element reads
 * wrong, or not at all, without a word.
 */
export function refuseOlderPlaywright(version: string, range: string): void {
  const rank = (stated: string) => {
    const [major, minor] = /(\d+)\.(\d+)/.exec(stated)!.slice(1).map(Number);
    return major! * 1000 + minor!;
  };
  if (rank(version) >= rank(range)) return;
  throw new RuntimeStateError(
    `ayme does not support Playwright ${version}. Update the project's Playwright, for example with: npm install -D "@playwright/test@${range}"`
  );
}
