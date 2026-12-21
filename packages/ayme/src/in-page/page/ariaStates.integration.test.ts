// The guard for moving the pinned capture to another Playwright commit
// (scripts/syncInjectedScript.mjs): every state the capture writes on a node,
// core's tree writes on that node too. Core's playwrightAriaStates.integration.test.ts
// holds the installed Playwright to the same contract.
import { ariaStatesBody, statesCoreDrops } from "@ayme-dev/core/testing";
import { expect, it } from "vitest";

import {
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";
import { inPage } from "../host/inPage";

useChromium();

it("writes no state that core's tree drops", async () => {
  const page = await pageShowing(ariaStatesBody);

  const { fullText } = await inPage(page).capture();

  expect(fullText).toContain("[invalid]");
  expect(statesCoreDrops(fullText)).toStrictEqual([]);
});
