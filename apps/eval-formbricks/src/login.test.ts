import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { withholdTokens } from "./environment.ts";
import { usageLimitError, withFallbackLogin } from "./login.ts";
import { runsRoot } from "./paths.ts";
import { defaultScenarioId, startupScenarios } from "./scenarios.ts";
import { runStartup } from "./startup.ts";
import { resultEvent } from "./transcript.ts";

// A new one for each test of the retry, which remembers a limited login for the rest of the process.
let firstToken = "first-token-for-the-test";
const fallbackToken = "fallback-token-for-the-test";
const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures"
);

describe("a result event's usage limit", () => {
  const usageLimit = (result: string, isError = true) =>
    resultEvent(JSON.stringify({ type: "result", is_error: isError, result }))
      ?.usageLimit;

  it("matches each text Claude Code gives for an exhausted login", () => {
    for (const text of [
      "You've hit your weekly limit · resets Nov 20, 9am (UTC)",
      "You've hit your team's shared budget. /model to switch models.",
      "You've reached your Fable limit.",
      "You're out of usage credits · resets Nov 20 · progress saved",
      "You're out of extra usage",
      "Credit balance is too low",
      "Your org is out of usage · add funds to continue",
      "Your seat type doesn't include usage credits",
      "Your usage allocation has been disabled by your admin",
      "Your group's usage limit is set to $0",
      "This service is disabled for your org",
      "Your model policy only allows Fable, which requires usage credits · /model to set it up",
      "Sonnet 5.5 requires usage credits. Switch to another model, or manage usage credits at claude.ai/settings/usage, to continue.",
      "API Error: Usage credits required for 1M context · run /usage-credits to turn them on (they take effect in a new session), or /model sonnet to switch to standard context",
    ])
      expect(usageLimit(text), text).toBe(true);
  });

  it("matches a refused subscription by its code, whatever the text", () => {
    const refused = (isError: boolean) =>
      resultEvent(
        JSON.stringify({
          type: "result",
          is_error: isError,
          api_error_code: "oauth_not_allowed_for_organization",
          result: "Your organization has disabled Claude subscription access",
        })
      )?.usageLimit;
    expect(refused(true)).toBe(true);
    expect(refused(false)).toBe(false);
  });

  it("leaves overload, other errors and quoted texts alone", () => {
    for (const text of [
      "API Error: 529 overloaded",
      "Server is temporarily limiting requests (not your usage limit)",
      "Opus is experiencing high load, please use /model to switch to Sonnet",
      "I told you: You've hit your weekly limit",
      "Fast mode requires usage credits. Run /usage-credits to continue.",
      "Your account is on hold and can't sign in to Claude Code. View details or appeal: https://claude.ai/appeal",
    ])
      expect(usageLimit(text), text).toBe(false);
    // The same text in a result that is not an error is the model's, not the CLI's.
    expect(usageLimit("You've hit your weekly limit", false)).toBe(false);
  });
});

describe("withFallbackLogin without a second token", () => {
  const exported = { CLAUDE_CODE_OAUTH_TOKEN: firstToken };
  let directory: string;
  afterEach(() => rm(directory, { recursive: true }));

  it("lets a limited run stand, as before there was a second login", async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "eval-login-"));
    const outcome = await withFallbackLogin(
      directory,
      (login) =>
        Promise.resolve(usageLimitError({ usageLimited: true }, login, "x")),
      () => undefined,
      exported
    );
    expect(outcome).toBeNull();
  });

  it("does not look for one before the first login is limited", async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "eval-login-"));
    // An env file that cannot be read: a folder in its place.
    await mkdir(path.join(directory, ".env.local"));
    await expect(
      withFallbackLogin(
        directory,
        () => Promise.resolve("served"),
        () => undefined,
        exported
      )
    ).resolves.toBe("served");
  });

  it("lets a limited run stand when the fallback cannot be read", async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "eval-login-"));
    await mkdir(path.join(directory, ".env.local"));
    const lines: string[] = [];
    const outcome = await withFallbackLogin(
      directory,
      (login) =>
        Promise.resolve(usageLimitError({ usageLimited: true }, login, "x")),
      (line) => lines.push(line),
      exported
    );
    expect(outcome).toBeNull();
    expect(lines.join("\n")).toContain("The fallback login cannot be read");
  });
});

/**
 * The startup lane is a real caller of the retry. The stand-in `claude`
 * answers by the OAuth token it receives, so a harness that sent the same
 * token twice would fail these, and it logs the tokens each of its processes
 * was handed.
 */
describe("runStartup across two logins", () => {
  const id = `login-test-${Math.random().toString(16).slice(2, 8)}`;
  const scenario = { ...startupScenarios[defaultScenarioId], id };
  const tokenLog = path.join(os.tmpdir(), `eval-login-tokens-${id}.jsonl`);
  afterEach(async () => {
    vi.unstubAllEnvs();
    withholdTokens({});
    await rm(tokenLog, { force: true });
  });
  afterAll(async () => {
    for (const name of await runFolders())
      await rm(path.join(runsRoot, name), { recursive: true, force: true });
  });

  const fixture = (name: string) => path.join(fixturesDir, name);
  // The runs folder does not exist before the first run has created it.
  async function runFolders() {
    const names = await readdir(runsRoot).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return [] as string[];
      throw error;
    });
    return names.filter((name) => name.includes(`-startup-${id}-`));
  }

  function logins(fixtureOf: { first: string; fallback: string }) {
    firstToken = `first-token-${Math.random().toString(16).slice(2)}`;
    vi.stubEnv(
      "PATH",
      [path.join(fixturesDir, "bin"), path.dirname(process.execPath)].join(
        path.delimiter
      )
    );
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", firstToken);
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN_FALLBACK", fallbackToken);
    vi.stubEnv(
      "FAKE_CLAUDE_BY_TOKEN",
      JSON.stringify({
        [firstToken]: fixture(fixtureOf.first),
        [fallbackToken]: fixture(fixtureOf.fallback),
      })
    );
    vi.stubEnv("FAKE_CLAUDE_TOKEN_LOG", tokenLog);
    // As `runMain` does before every command.
    withholdTokens();
  }

  /** Each `claude` process the run started, in order, with the token variables it was handed. */
  async function tokensHanded() {
    return (await readFile(tokenLog, "utf8"))
      .trim()
      .split("\n")
      .map((line) => {
        const { command, tokens } = JSON.parse(line) as {
          command: string;
          tokens: Record<string, string>;
        };
        const child =
          command === "--version" || command === "auth" ? command : "agent";
        return { child, tokens };
      });
  }

  const start = () =>
    runStartup({ scenario, model: "sonnet", timeoutMs: 10_000 });

  it("repeats the run on the fallback login when the first is limited and records the login by name", async () => {
    logins({ first: "limit-in-setup.jsonl", fallback: "startup-exact.jsonl" });
    const known = new Set(await runFolders());
    const { result, runDir } = await start();
    expect(result.login).toBe("fallback");
    expect(result.pass).toBe(true);
    const first = { CLAUDE_CODE_OAUTH_TOKEN: firstToken };
    const fallback = { CLAUDE_CODE_OAUTH_TOKEN: fallbackToken };
    expect(await tokensHanded()).toEqual([
      { child: "--version", tokens: {} },
      { child: "auth", tokens: first },
      { child: "agent", tokens: first },
      { child: "--version", tokens: {} },
      { child: "auth", tokens: fallback },
      { child: "agent", tokens: fallback },
    ]);
    // Both attempts leave their own folder; the discarded one keeps its transcript.
    const created = (await runFolders()).filter((name) => !known.has(name));
    expect(created).toHaveLength(2);
    const discarded = created.find((name) => !runDir.endsWith(name));
    expect(discarded).toBeDefined();
    expect(existsSync(path.join(runsRoot, discarded!, "result.json"))).toBe(
      false
    );
    expect(
      await readFile(
        path.join(runsRoot, discarded!, "transcript.jsonl"),
        "utf8"
      )
    ).toContain("You've hit your weekly limit");
  });

  it("goes straight to the fallback login in the runs after a limit", async () => {
    logins({ first: "limit-in-setup.jsonl", fallback: "startup-exact.jsonl" });
    await start();
    const before = (await runFolders()).length;
    const { result } = await start();
    expect(result.login).toBe("fallback");
    expect(await runFolders()).toHaveLength(before + 1);
    const agents = (await tokensHanded()).filter(
      ({ child }) => child === "agent"
    );
    expect(agents.map(({ tokens }) => tokens.CLAUDE_CODE_OAUTH_TOKEN)).toEqual([
      firstToken,
      fallbackToken,
      fallbackToken,
    ]);
  });

  it("uses the first login alone when it is not limited", async () => {
    logins({ first: "startup-exact.jsonl", fallback: "limit-in-setup.jsonl" });
    const before = (await runFolders()).length;
    const { result } = await start();
    expect(result.login).toBe("first");
    expect(await runFolders()).toHaveLength(before + 1);
  });

  it("does not switch logins for an error that is not a usage limit", async () => {
    // "API Error: 529 overloaded"
    logins({ first: "setup-failed.jsonl", fallback: "startup-exact.jsonl" });
    const before = (await runFolders()).length;
    await expect(start()).rejects.toThrow(/the setup turn ended with an error/);
    expect(await runFolders()).toHaveLength(before + 1);
  });

  it("stops with a message that says both logins are at their limit", async () => {
    logins({ first: "limit-in-setup.jsonl", fallback: "limit-in-setup.jsonl" });
    await expect(start()).rejects.toThrow(
      /^Both Claude Code logins are at their usage limit or refused, so the run cannot complete\. The transcript is in /
    );
  });

  it("names the second login's variable when Claude Code does not accept its token", async () => {
    logins({ first: "limit-in-setup.jsonl", fallback: "startup-exact.jsonl" });
    vi.stubEnv(
      "FAKE_CLAUDE_BY_TOKEN",
      JSON.stringify({ [firstToken]: fixture("limit-in-setup.jsonl") })
    );
    await expect(start()).rejects.toThrow(
      "Claude Code does not accept the CLAUDE_CODE_OAUTH_TOKEN_FALLBACK"
    );
  });
});
