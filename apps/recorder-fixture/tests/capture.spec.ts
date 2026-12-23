import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RecorderWindow } from "@ayme-dev/recorder-window/testing";
import { chromium } from "@playwright/test";

import { CartPage } from "#pom/CartPage";
import { LoginPage } from "#pom/LoginPage";
import { expect, fixtureProject, personAt, test } from "./fixtures";
import { stockTraceTool } from "./stockTrace";

/** The window's address, once the command has printed it. */
const windowUrlOf = (stdout: string) =>
  /^Recorder UI: (http:\/\/127\.0\.0\.1:\d+\/)$/m.exec(stdout)?.[1];

test.describe("ayme capture <url>", () => {
  test("opens the page in Chromium and ends with 'empty' when it is stopped from the terminal", async ({
    fixturePages,
    runRecorder,
  }) => {
    const run = await runRecorder(["capture", fixturePages.url()]);
    await run.waitForStdout(`Opened ${fixturePages.url()}`);

    await expect
      .poll(() => fixturePages.requests)
      .toContainEqual({
        path: "/",
        userAgent: expect.stringContaining("Chrome/"),
      });

    run.interrupt();

    expect(await run.exit).toEqual({ code: 0, signal: null });
    expect(run.stdout()).toContain(
      "Recording was empty; no recording package was created."
    );
    expect(run.stderr()).toBe("");
  });

  test("prints the window's address, and opens the window as a second window of the browser it launched, apart from what it records", async ({
    fixturePages,
    runRecorder,
  }) => {
    const run = await runRecorder(["capture", fixturePages.url()]);
    await run.waitForStdout("Recorder UI: ");
    const windowUrl = windowUrlOf(run.stdout());
    expect(windowUrl).toBeDefined();

    const browser = await chromium.connectOverCDP(run.debugEndpoint);
    try {
      // The browser's own list of its pages, with the context of each.
      const cdp = await browser.newBrowserCDPSession();
      const pages = async () =>
        (await cdp.send("Target.getTargets")).targetInfos.filter(
          (target) => target.type === "page"
        );
      // Both contexts come from the one read that listed both pages: a
      // later read once missed the window's address, for a reason not found.
      let listed: Awaited<ReturnType<typeof pages>> = [];
      await expect
        .poll(async () => {
          listed = await pages();
          return listed.map((target) => target.url).sort();
        })
        .toEqual([fixturePages.url(), windowUrl].sort());
      const contextOf = (url: string) =>
        listed.find((target) => target.url === url)!.browserContextId;
      // A context of its own: the recorder's page hooks, Playwright's
      // recorder and the trace are all the recorded context's.
      expect(contextOf(windowUrl!)).not.toBe(contextOf(fixturePages.url()));
      // Playwright learns of a page and its address a moment after the
      // browser lists it.
      const pageAt = async (url: string) => {
        const find = () =>
          browser
            .contexts()
            .flatMap((context) => context.pages())
            .find((page) => page.url() === url);
        await expect.poll(() => find() !== undefined).toBe(true);
        return find()!;
      };
      expect(
        await (
          await pageAt(windowUrl!)
        ).evaluate(() => "__aymeRecorderHeld" in globalThis)
      ).toBe(false);
      expect(
        await (
          await pageAt(fixturePages.url())
        ).evaluate(() => "__aymeRecorderHeld" in globalThis)
      ).toBe(true);
      // It is the recorder's window, live.
      await expect(
        new RecorderWindow(await pageAt(windowUrl!)).controls.recordButton
      ).toBeEnabled();

      run.interrupt();
      expect(await run.exit).toEqual({ code: 0, signal: null });
    } finally {
      await browser.close();
    }
  });

  test("ends with 'empty' when the last page is closed", async ({
    fixturePages,
    runRecorder,
  }) => {
    const run = await runRecorder(["capture", fixturePages.url()]);
    await run.waitForStdout(`Opened ${fixturePages.url()}`);

    await run.closePage(fixturePages.url());

    expect(await run.exit).toEqual({ code: 0, signal: null });
    expect(run.stdout()).toContain(
      "Recording was empty; no recording package was created."
    );
    expect(run.stderr()).toBe("");
  });

  test("closing the recorded page ends the recorder and closes its window", async ({
    fixturePages,
    runRecorder,
  }) => {
    const run = await runRecorder(["capture", fixturePages.url()]);
    await run.waitForStdout("Recorder UI: ");
    const windowUrl = windowUrlOf(run.stdout())!;
    const browser = await chromium.connectOverCDP(run.debugEndpoint);
    try {
      const windowAt = () =>
        browser
          .contexts()
          .flatMap((context) => context.pages())
          .find((page) => page.url() === windowUrl);
      await expect.poll(windowAt).toBeDefined();
      const windowPage = windowAt()!;
      await expect(
        new RecorderWindow(windowPage).controls.recordButton
      ).toBeEnabled();

      await run.closePage(fixturePages.url());

      expect(await run.exit).toEqual({ code: 0, signal: null });
      await expect.poll(() => windowPage.isClosed()).toBe(true);
      expect(run.stdout()).toContain(
        "Recording was empty; no recording package was created."
      );
    } finally {
      await browser.close();
    }
  });

  test("a second stop from the terminal does no harm", async ({
    fixturePages,
    runRecorder,
  }) => {
    const run = await runRecorder(["capture", fixturePages.url()]);
    await run.waitForStdout(`Opened ${fixturePages.url()}`);

    run.interrupt();
    run.interrupt();

    expect(await run.exit).toEqual({ code: 0, signal: null });
    expect(run.stdout()).toContain(
      "Recording was empty; no recording package was created."
    );
  });

  test("SIGHUP, which a closed terminal sends, ends the recorder as Ctrl+C does: the recording and the storage state are saved, also with the command's output closed", async ({
    fixturePages,
    runRecorder,
  }, testInfo) => {
    const project = testInfo.outputPath("project");
    await mkdir(project, { recursive: true });
    const file = testInfo.outputPath("state.json");
    const url = fixturePages.url("/login.html");
    const run = await runRecorder(
      ["capture", url, "--start-recording", "--save-storage", file],
      { cwd: project }
    );
    await run.waitForStdout(`Opened ${url}`);
    const browser = await chromium.connectOverCDP(run.debugEndpoint);
    try {
      const find = () =>
        browser
          .contexts()
          .flatMap((context) => context.pages())
          .find((open) => open.url() === url);
      await expect.poll(() => find() !== undefined).toBe(true);
      const page = find()!;
      const login = new LoginPage(page);
      const person = personAt(await page.context().newCDPSession(page));
      await person.click(login.logInButton);
      await expect(login.who).toHaveText("Logged in as ada");
      await person.pause();

      run.hangUp();
      expect(await run.exit).toEqual({ code: 0, signal: null });
    } finally {
      await browser.close();
    }

    const recordings = join(project, "ayme", "recordings");
    const saved = (await readdir(recordings)).find((name) =>
      name.startsWith("rec_")
    );
    const text = await readFile(
      join(recordings, saved!, "package.yaml"),
      "utf8"
    );
    expect(text).toContain("kind: interaction");
    expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({
      cookies: [expect.objectContaining({ name: "session", value: "s3cret" })],
    });
  });

  test("--start-recording opens already recording: the package and its trace hold the first page load, and Finish saves them", async ({
    fixturePages,
    runRecorder,
  }, testInfo) => {
    test.setTimeout(60_000);
    // A project of the test's own, inside this app: its Playwright is the
    // app's, and its recordings are the test's.
    const project = testInfo.outputPath("project");
    await mkdir(project, { recursive: true });
    const url = fixturePages.url("/cart.html");
    const run = await runRecorder(["capture", url, "--start-recording"], {
      cwd: project,
    });
    await run.waitForStdout("Recorder UI: ");
    const browser = await chromium.connectOverCDP(run.debugEndpoint);
    try {
      const pageAt = async (at: string) => {
        const find = () =>
          browser
            .contexts()
            .flatMap((context) => context.pages())
            .find((page) => page.url() === at);
        await expect.poll(() => find() !== undefined).toBe(true);
        return find()!;
      };
      const window = new RecorderWindow(
        await pageAt(windowUrlOf(run.stdout())!)
      );
      // Recording, with nothing pressed.
      await expect(window.controls.stopButton).toBeEnabled();
      await expect(window.controls.recordButton).toHaveCount(0);

      const page = await pageAt(url);
      const cart = new CartPage(page);
      const person = personAt(await page.context().newCDPSession(page));
      await person.click(cart.addItemButton);
      await expect(cart.itemCount).toHaveText("Items: 1");
      await window.controls.finishButton.click();
      expect(await run.exit).toEqual({ code: 0, signal: null });
    } finally {
      await browser.close();
    }

    const saved = /^Recording package: (.*)$/m.exec(run.stdout())?.[1];
    expect(saved).toBeDefined();
    const text = await readFile(saved!, "utf8");
    // The first Visit is the first page load.
    expect(text).toMatch(
      new RegExp(
        `visits:\\n  - visitId: \\w+\\n    url: ${url.replaceAll(".", "\\.")}\\n    cause: initial\\n`
      )
    );
    expect(text).toContain("kind: interaction");
    // The trace holds that load's request, which the tool names by its
    // file.
    const stock = await stockTraceTool();
    try {
      await stock.open(join(saved!, "..", "trace.zip"));
      expect(await stock.command("requests")).toMatch(
        /GET\s+200\s+cart\.html\s/
      );
    } finally {
      await stock.close();
    }
  });

  test("on a Playwright newer than ayme supports, says so once at the start, above the first page in the window and in the package's header, and records all the same", async ({
    fixturePages,
    runRecorder,
  }, testInfo) => {
    test.setTimeout(60_000);
    // A project whose Playwright is this app's, under a package.json that
    // states a version newer than any ayme supports: the recorder reads
    // the version from there, and loads the app's own files.
    const project = testInfo.outputPath("project");
    const installed = join(project, "node_modules", "@playwright", "test");
    await mkdir(installed, { recursive: true });
    const real = await realpath(
      join(fixtureProject, "node_modules", "@playwright", "test")
    );
    for (const name of await readdir(real))
      if (name !== "package.json")
        await symlink(join(real, name), join(installed, name));
    const manifest = JSON.parse(
      await readFile(join(real, "package.json"), "utf8")
    ) as Record<string, unknown>;
    await writeFile(
      join(installed, "package.json"),
      JSON.stringify({ ...manifest, version: "1.99.0" })
    );
    // The newest Playwright ayme supports, from the one file that states it.
    const { lastVerified } = JSON.parse(
      await readFile(
        join(
          fixtureProject,
          "..",
          "..",
          "packages",
          "browser",
          "playwright-range.json"
        ),
        "utf8"
      )
    ) as { lastVerified: string };
    const said = `Playwright 1.99.0 is newer than ayme supports (up to ${lastVerified}). Recording works, but a step may be missed or misread.`;
    const url = fixturePages.url("/cart.html");

    const run = await runRecorder(["capture", url, "--start-recording"], {
      cwd: project,
    });
    await run.waitForStdout("Recorder UI: ");
    expect(run.stdout().split("\n")[0]).toBe(said);
    const browser = await chromium.connectOverCDP(run.debugEndpoint);
    try {
      const pageAt = async (at: string) => {
        const find = () =>
          browser
            .contexts()
            .flatMap((context) => context.pages())
            .find((page) => page.url() === at);
        await expect.poll(() => find() !== undefined).toBe(true);
        return find()!;
      };
      const window = new RecorderWindow(
        await pageAt(windowUrlOf(run.stdout())!)
      );
      await expect.poll(() => window.timeline.setupNoteText()).toBe(said);

      const page = await pageAt(url);
      const cart = new CartPage(page);
      const person = personAt(await page.context().newCDPSession(page));
      await person.click(cart.addItemButton);
      await expect(cart.itemCount).toHaveText("Items: 1");
      await window.controls.finishButton.click();
      expect(await run.exit).toEqual({ code: 0, signal: null });
    } finally {
      await browser.close();
    }

    expect(run.stdout().split(said)).toHaveLength(2);
    expect(run.stderr()).toBe("");
    const saved = /^Recording package: (.*)$/m.exec(run.stdout())?.[1];
    const text = await readFile(saved!, "utf8");
    expect(text.split("\nvisits:\n")[0]).toMatch(
      /\nplaywright:\n {2}version: 1\.99\.0\n {2}verified: false$/
    );
    expect(text).toContain("kind: interaction");
  });

  test("names Playwright's own command that installs Chromium when the project's Playwright has none", async ({
    fixturePages,
    runRecorder,
  }) => {
    // Playwright looks for its browsers in this empty folder.
    const browsers = await mkdtemp(join(tmpdir(), "ayme-capture-no-chromium-"));
    try {
      const run = await runRecorder(["capture", fixturePages.url()], {
        env: { PLAYWRIGHT_BROWSERS_PATH: browsers },
      });

      expect(await run.exit).toEqual({ code: 1, signal: null });
      expect(run.stderr()).toMatch(/^Playwright could not open Chromium\. /);
      expect(run.stderr()).toMatch(
        /\nIf Chromium is not installed for the project's Playwright, install it with: npx playwright install chromium\n$/
      );
      expect(fixturePages.requests).toEqual([]);
    } finally {
      await rm(browsers, { recursive: true });
    }
  });

  test("fails with a reason, not a stack trace, in a project with no Playwright installed", async ({
    fixturePages,
    runRecorder,
  }) => {
    // Outside the repository, so no Playwright is installed in it or above
    // it. The command brings none of its own.
    const project = await realpath(
      await mkdtemp(join(tmpdir(), "ayme-recorder-no-playwright-"))
    );
    try {
      const run = await runRecorder(["capture", fixturePages.url()], {
        cwd: project,
      });

      expect(await run.exit).toEqual({ code: 1, signal: null });
      expect(run.stderr()).toBe(
        `No Playwright is installed in ${project}. The recorder uses the project's own Playwright: install it there, for example with "npm install -D @playwright/test".\n`
      );
      expect(run.stdout()).toBe("");
      expect(fixturePages.requests).toEqual([]);
    } finally {
      await rm(project, { recursive: true });
    }
  });
});
