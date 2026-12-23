import type { Page } from "@playwright/test";
import { selectorForRef } from "@ayme-dev/core/structural-observation";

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

/**
 * Throws for a Page of another copy of Playwright than the one that has the
 * `ayme-ref` engine: ayme reaches each element it reads through that engine,
 * so there every one would read as empty.
 */
export async function refuseAnotherPlaywright(page: Page): Promise<void> {
  try {
    await page.locator(selectorForRef("s_0")).count();
  } catch (error) {
    // Any other failure, such as a closed page, is the start's own to report.
    if (!String(error).includes('Unknown engine "ayme-ref"')) return;
    throw new RuntimeStateError(
      "This Page comes from another copy of Playwright than the @playwright/test ayme uses, so ayme cannot read its elements. Install one version of Playwright in the project, and open the Page with it."
    );
  }
}
