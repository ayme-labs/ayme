import { appendFile } from "node:fs/promises";

import { expect, test } from "../tests/aymeCommand";

// How long an agent waits for one `ayme call` on a large page (#1044): the
// command from its start to its exit, on a page of plain rows, with no
// Inspector open. It only reports: to the terminal, and to the summary of a
// CI run, where GITHUB_STEP_SUMMARY names the file to write.

const ROWS = 5_000;
const CALLS = 12;

const seconds = (ms: number) => (ms / 1_000).toFixed(2);

/** The middle of the times, and the shortest and longest. */
function summed(times: readonly number[]) {
  const sorted = times.toSorted((a, b) => a - b);
  return {
    // The two middle times, which are one for an odd number of them.
    median:
      (sorted[(sorted.length - 1) >> 1]! + sorted[sorted.length >> 1]!) / 2,
    shortest: sorted[0]!,
    longest: sorted.at(-1)!,
  };
}

test(`the time of a click on a page of ${ROWS} rows`, async ({
  ayme,
  baseURL,
}) => {
  test.setTimeout(180_000);
  await ayme("open", `${baseURL}/rows.html?rows=${ROWS}`);

  /** One call's time. The answer shows that the call did its work: a
   * refused one is quicker, and would pass for a fast call. */
  const timed = async (click: number) => {
    const started = performance.now();
    const { stdout, stderr } = await ayme("call", "RowsPage.click");
    const took = performance.now() - started;
    expect(stdout, stderr).toContain(`Clicks: ${click}`);
    return took;
  };

  // A page's first call also starts what later calls find running.
  await timed(1);
  const times: number[] = [];
  for (let call = 0; call < CALLS; call += 1) times.push(await timed(call + 2));

  const { median, shortest, longest } = summed(times);
  const report = [
    `### Time of one \`ayme call\` on a page of ${ROWS} rows`,
    "",
    "| Call | Median | Range | Calls |",
    "| --- | --- | --- | --- |",
    `| click a button | ${seconds(median)} s | ${seconds(shortest)}–${seconds(longest)} s | ${CALLS} |`,
    "",
    "From the start of the command to its exit, with the Inspector closed. The speed of CI's machines varies, so a slower time in one run alone does not show that a change made ayme slower.",
    "",
  ].join("\n");
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
});
