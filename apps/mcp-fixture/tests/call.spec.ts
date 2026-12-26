import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

import { expect, test } from "./aymeCommand";

// `ayme call`, run as a child process against a real browser: a Run of the
// project's Page Objects in Node, on a page that contains no ayme. The
// test's own Playwright connection plays the developer's browser automation.

/** The address `ayme open` printed. */
const addressIn = (stdout: string) =>
  /at (http:\/\/127\.0\.0\.1:\d+)\./.exec(stdout)?.[1];

/** The page of the Session's browser, as the browser automation reaches
 * it; the connection closes with the test. */
async function automationPage(stdout: string): Promise<Page> {
  const browser = await chromium.connectOverCDP(addressIn(stdout)!);
  cleanups.push(() => browser.close());
  return browser.contexts()[0]!.pages()[0]!;
}

const cleanups: (() => Promise<void>)[] = [];
test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** Whether `promise` is still pending after `ms`. */
async function stillPending(promise: Promise<unknown>, ms = 1_000) {
  let settled = false;
  void promise.then(() => (settled = true));
  await new Promise((resolve) => setTimeout(resolve, ms));
  return !settled;
}

test("ayme call runs a Page Object Tool and prints the short answer: what the action returned and how the Page Object Tree changed", async ({
  ayme,
  baseURL,
  project,
}) => {
  await ayme("open", `${baseURL}/shop.html`);

  expect(
    await ayme(
      "call",
      "Basket.add",
      "--params",
      '{"id": "po1", "args": {"item": "Milk"}}'
    )
  ).toEqual({
    code: 0,
    stdout: [
      "settled: true",
      "changes:",
      "Basket po1",
      "  items:",
      "    + - listitem: Milk",
      "",
    ].join("\n"),
    stderr: "",
  });
  // A tool of a Page Object without a root takes its action's own
  // parameters, here none.
  expect(await ayme("call", "ShopPage.readHeading")).toEqual({
    code: 0,
    stdout: 'settled: true\nresult: "Shop"\n',
    stderr: "",
  });
  // Playwright's own objects are told by private fields of theirs, which
  // another version could rename: its Page would then print its insides.
  expect(await ayme("call", "ShopPage.readParts")).toEqual({
    code: 0,
    stdout:
      "settled: true\nresult as text: { heading: getByRole('heading', { level: 1 }), page: [Page] }\n",
    stderr: "",
  });

  await writeFile(join(project, "clear.json"), '{"id": "po1"}');
  expect(
    JSON.parse(
      (await ayme("call", "Basket.clear", "--params", "@clear.json", "--json"))
        .stdout
    )
  ).toEqual({
    ok: true,
    text: expect.stringContaining("settled: true"),
    data: {
      settled: true,
      changes: expect.stringContaining("- listitem: Milk"),
    },
  });
});

test("an unknown tool, an unknown id and invalid parameters are each answered on stderr with exit code 1, and no Run starts", async ({
  ayme,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/shop.html`);
  const refused = (stderr: string) => ({ code: 1, stdout: "", stderr });

  expect(await ayme("call", "Basket.empty")).toEqual(
    refused('RuntimeStateError: There is no tool "Basket.empty".\n')
  );
  // A tool of the Session's Host that is no Page Object Tool is none.
  expect(await ayme("call", "page_objects")).toEqual(
    refused('RuntimeStateError: There is no tool "page_objects".\n')
  );
  expect(
    await ayme(
      "call",
      "Basket.add",
      "--params",
      '{"id": "po9", "args": {"item": "Milk"}}'
    )
  ).toEqual(
    refused(
      'RefResolutionError: Cannot call Basket.add on Page Object "po9": it is not on the page.\n'
    )
  );
  expect(
    await ayme("call", "Basket.add", "--params", '{"args": {"item": "Milk"}}')
  ).toEqual(refused("ToolInputError: Input property id is required.\n"));
  expect(await ayme("call", "Basket.add", "--params", "{id: po1}")).toEqual({
    code: 1,
    stdout: "",
    stderr: expect.stringMatching(/^--params is not JSON: /),
  });
  expect(await ayme("page-objects")).toMatchObject({
    stdout: expect.stringContaining("Basket po1\n  items: []\n"),
  });
});

test("after an action that loads another document, the answer gives the URL it loads and no Page Object Tree, and a listing then reads the new page", async ({
  ayme,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/sign-in.html`);

  expect(
    await ayme("call", "SignInPage.signIn", "--params", '{"name": "Ada"}')
  ).toEqual({
    code: 0,
    stdout: `settled: false\nurl: ${baseURL}/account.html?name=Ada\n`,
    stderr: "",
  });
  // The account page may still be loading when the first listing reads.
  await expect
    .poll(async () => (await ayme("page-objects")).stdout)
    .toContain('AccountPage\n  heading: heading "Account" [level=1]');
});

test("an error thrown by Page Object code ends only its Run, and the Session catches what nothing else caught", async ({
  ayme,
  baseURL,
}) => {
  const opened = await ayme("open", `${baseURL}/account.html`);
  const page = await automationPage(opened.stdout);

  expect(await ayme("call", "AccountPage.fail")).toEqual({
    code: 1,
    stdout: "",
    stderr: "The account is locked.\n",
  });
  expect(await ayme("call", "AccountPage.leaveUncaught")).toMatchObject({
    code: 0,
  });
  // The uncaught error and rejection fire once the Run has answered.
  await page.evaluate(() => Object.assign(window, { leave: true }));
  await new Promise((resolve) => setTimeout(resolve, 500));

  expect(await ayme("call", "ShopPage.readHeading")).toEqual({
    code: 0,
    stdout: 'settled: true\nresult: "Account"\n',
    stderr: "",
  });
});

test("a Playwright call in an action that names no timeout gives up after 5 seconds, as the call of a browser automation does", async ({
  ayme,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/account.html`);

  const started = Date.now();
  expect(await ayme("call", "AccountPage.clickMissing")).toMatchObject({
    code: 1,
    stderr: expect.stringContaining("Timeout 5000ms exceeded"),
  });
  // Well under Playwright's own 30 seconds.
  expect(Date.now() - started).toBeLessThan(15_000);
});

test("a Session uses the test id attribute and the action time limit of the project's Playwright config", async ({
  ayme,
  baseURL,
  project,
}) => {
  await writeFile(
    join(project, "playwright.config.ts"),
    [
      'import { defineConfig } from "@playwright/test";',
      "",
      "export default defineConfig({",
      '  use: { testIdAttribute: "data-qa", actionTimeout: 1_000 },',
      "});",
      "",
    ].join("\n")
  );
  await ayme("open", `${baseURL}/account.html`);

  expect(await ayme("call", "AccountPage.readBalance")).toEqual({
    code: 0,
    stdout: 'settled: true\nresult: "42 EUR"\n',
    stderr: "",
  });
  expect(await ayme("call", "AccountPage.clickMissing")).toMatchObject({
    code: 1,
    stderr: expect.stringContaining("Timeout 1000ms exceeded"),
  });
});

test("a Session started with ayme open resolves a relative URL, its own and one an action goes to, against the baseURL of the project's Playwright config", async ({
  ayme,
  baseURL,
  project,
}) => {
  await writeFile(
    join(project, "playwright.config.ts"),
    [
      'import { defineConfig } from "@playwright/test";',
      "",
      `export default defineConfig({ use: { baseURL: "${baseURL}" } });`,
      "",
    ].join("\n")
  );
  await ayme("open", "/account.html");

  expect(await ayme("call", "AccountPage.openShop")).toEqual({
    code: 0,
    stdout: `settled: false\nurl: ${baseURL}/shop.html\n`,
    stderr: "",
  });
});

test("ayme open starts when the Playwright projects of the config do not agree on baseURL and locateOnlyVisible, applies neither, and says so, also when a relative URL fails", async ({
  ayme,
  baseURL,
  project,
}) => {
  await writeFile(
    join(project, "playwright.config.ts"),
    `export default { projects: [{ name: "a", use: { baseURL: "${baseURL}", locateOnlyVisible: true } }, { name: "b" }] };\n`
  );
  const refused = {
    code: 1,
    stdout: "",
    stderr: expect.stringMatching(
      /Cannot navigate to invalid URL\n[^]*\nYour Playwright projects do not agree on baseURL, so ayme does not apply it\. Use full URLs\.\n$/
    ),
  };
  expect(await ayme("open", "/account.html")).toEqual(refused);

  expect(await ayme("open", `${baseURL}/account.html`)).toEqual({
    code: 0,
    stdout: expect.stringMatching(
      /\nYour Playwright projects do not agree on baseURL and locateOnlyVisible, so ayme applies neither\. Use full URLs\.\n$/
    ),
    stderr: "",
  });
  expect(await ayme("call", "AccountPage.readFirstSave")).toMatchObject({
    stdout: expect.stringContaining('"Save in the closed menu"'),
  });
  expect(await ayme("call", "AccountPage.openShop")).toEqual(refused);
});

test("a Session started with ayme open has locators find only visible elements when the project's Playwright config sets locateOnlyVisible", async ({
  ayme,
  baseURL,
  project,
}) => {
  await ayme("open", `${baseURL}/account.html`);
  expect(await ayme("call", "AccountPage.readFirstSave")).toEqual({
    code: 0,
    stdout: 'settled: true\nresult: "Save in the closed menu"\n',
    stderr: "",
  });
  await ayme("close");

  await writeFile(
    join(project, "playwright.config.ts"),
    [
      'import { defineConfig } from "@playwright/test";',
      "",
      "export default defineConfig({ use: { locateOnlyVisible: true } });",
      "",
    ].join("\n")
  );
  await ayme("open", `${baseURL}/account.html`);

  expect(await ayme("call", "AccountPage.readFirstSave")).toEqual({
    code: 0,
    stdout: 'settled: true\nresult: "Save"\n',
    stderr: "",
  });
});

test("a Run whose action waits on a callback that threw is answered with that error, and keeps the Tab's turn while its action waits", async ({
  ayme,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/account.html`);

  expect(await ayme("call", "AccountPage.throwInTimer")).toEqual({
    code: 1,
    stdout: "",
    stderr: "The timer the action waits on failed.\n",
  });
  // The action never returns, so the next command waits until `ayme close`.
  expect(await stillPending(ayme("tools"))).toBe(true);
});

test("one Run per Tab at a time: a call and a listing wait for the Run under way, which ayme gives no time limit", async ({
  ayme,
  baseURL,
}) => {
  const opened = await ayme("open", `${baseURL}/account.html`);
  const page = await automationPage(opened.stdout);

  const waiting = ayme("call", "AccountPage.waitForRelease");
  expect(await stillPending(waiting)).toBe(true);
  const reading = ayme("call", "ShopPage.readHeading");
  const listing = ayme("tools");
  expect(await stillPending(Promise.race([reading, listing]))).toBe(true);

  await page.evaluate(() => Object.assign(window, { released: true }));

  expect(await waiting).toMatchObject({ code: 0, stdout: "settled: true\n" });
  expect(await reading).toMatchObject({ code: 0 });
  expect(await listing).toMatchObject({
    code: 0,
    stdout: expect.stringContaining("AccountPage.waitForRelease"),
  });
});

test("ayme close does not wait for a Run: the Run's command is answered that the Session was closed", async ({
  ayme,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/account.html`);
  const waiting = ayme("call", "AccountPage.waitForRelease");
  expect(await stillPending(waiting)).toBe(true);

  expect(await ayme("close")).toMatchObject({ code: 0 });

  expect(await waiting).toEqual({
    code: 1,
    stdout: "",
    stderr: "The Session was closed before it answered this command.\n",
  });
  expect(await ayme("page-objects")).toMatchObject({
    code: 1,
    stderr: expect.stringContaining("No Session is open"),
  });
});
