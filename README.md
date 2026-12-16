<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/design-system/logo/lockup-dark.svg">
    <img src="packages/design-system/logo/lockup-light.svg" alt="ayme" width="200">
  </picture>
</p>

<h3 align="center">every step your agent takes<br>feeds your verification loop</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/@ayme-dev/cli"><img src="https://img.shields.io/npm/v/@ayme-dev/cli?label=npm&color=cb3837" alt="npm version of @ayme-dev/cli"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
</p>

Your coding agent verifies its work with your own browser automation, and writes Page Objects for the screens that have none yet. The next time it has to try that flow, it calls that method right away. By the time you write the e2e test, you're already 90% there.

<p align="center">
  <a href="https://ayme.dev"><img src="docs/readme/hero.webp" alt="A coding agent fills a survey editor with Playwright CLI, writes Page Objects for it, calls them with the ayme command, then writes an e2e test from them that passes" width="800"></a>
</p>

## What's in it

| Part                                                        | What it does                                                                                                                                                                                          |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [The `ayme` command](docs/guide/guides/connect-an-agent.md) | Your coding agent calls your Playwright Page Objects with it, beside the browser automation it already uses.                                                                                          |
| [`ayme inspect`](docs/guide/guides/inspector.md)            | The Inspector shows what your agent sees: the Page Objects on the page and the tools it can call. Every run is listed with its steps, whoever started it: your agent, or you, running a tool by hand. |
| [`ayme capture`](docs/guide/guides/recorder.md)             | Records a flow as you walk through your app, for your coding agent to turn into Page Objects and a Playwright test.                                                                                   |

## Quick start

Paste one of these into your coding agent.

**Let your agent explore.** It tries flows with your own browser automation, and maps each new screen into Page Objects as it goes:

```text
Install the ayme skill with `npx skills add "ayme-labs/ayme#main" --skill ayme`, then set up ayme in this project so you can call my Page Objects.
```

**Record a flow yourself.** When a flow is quicker to show than to explain, show it to your agent:

```text
Install the ayme-capture skill with `npx skills add "ayme-labs/ayme#main" --skill ayme-capture`, then set up the Recorder so I can record a flow.
```

To see what your agent sees, run `npx ayme inspect` while it works and open the address it prints, or ask your agent to show the Inspector in its chat.

<details>
<summary><b>Set up the <code>ayme</code> command by hand</b></summary>

1. Install the `ayme` command and Playwright as dev dependencies:

   ```sh
   npm install -D @ayme-dev/cli @ayme-dev/ayme "@playwright/test@>=1.62 <1.67"
   ```

2. Mark a Page Object Model and the actions to expose, in `ayme/pom/`:

   ```ts
   import { ayme } from "@ayme-dev/ayme";
   import type { Page } from "@playwright/test";

   @ayme
   export class ProjectsPage {
     private readonly page: Page;

     constructor(page: Page) {
       this.page = page;
     }

     @ayme.action
     async createProject(name: string) {
       await this.page.getByRole("button", { name: "New project" }).click();
       await this.page
         .getByRole("textbox", { name: "Project name" })
         .fill(name);
       await this.page.getByRole("button", { name: "Create" }).click();
     }
   }
   ```

3. List it in `ayme/page-objects.ts`:

   ```ts
   import type { AymeOptions } from "@ayme-dev/ayme";

   import { ProjectsPage } from "./pom/ProjectsPage";

   export default [ProjectsPage] satisfies AymeOptions["pageObjects"];
   ```

4. Install the `ayme` skill, which tells your agent how to connect ayme and its browser automation to one browser:

   ```sh
   npx skills add "ayme-labs/ayme#main" --skill ayme
   ```

[Connect an agent](docs/guide/guides/connect-an-agent.md) covers the rest: the versions that fit, Playwright CLI, Playwright MCP and agent-browser, and what each command prints.

</details>

## Closing the gap

While your coding agent builds features, it needs fast feedback to verify its work as it goes. Your e2e tests check the same features later, slowly, in CI. The two loops never meet, yet a well-written e2e test already holds everything the agent needs.

ayme connects them through the Page Objects your tests already use. What the agent checks while it works is what your suite proves on every run, and what it writes while it's building new features is what the new e2e test covering them can use.

<a name="with-and-without-ayme"></a>

## With and without ayme Page Objects

The same task on [Formbricks](https://github.com/formbricks/formbricks), a real survey app, done by Claude Code through three browser automation tools, each without and with ayme Page Objects beside it. Sign in, create a survey, save it, then open it again and change its question:

| Browser automation                     | Time   | Tool calls | Cost   |
| -------------------------------------- | ------ | ---------- | ------ |
| Playwright MCP                         | 49.0 s | 33         | $0.169 |
| Playwright MCP, with ayme Page Objects | 30.1 s | 9          | $0.060 |
| Playwright CLI, with its skill         | 59.3 s | 17         | $0.106 |
| Playwright CLI, with ayme Page Objects | 31.5 s | 9          | $0.060 |
| agent-browser, with its skill          | 49.6 s | 12         | $0.082 |
| agent-browser, with ayme Page Objects  | 29.5 s | 7          | $0.056 |

Claude Code on Claude Sonnet 5.5, medians of 10 runs each, every run passing. Measured on 29 Nov 2026 at [`22fb731`](https://github.com/ayme-labs/ayme/commit/22fb7318f1b10e15a3b755df0357ec4b05520dd7), before 0.4.0 was packaged. [The full results](apps/eval-formbricks/README.md#latest-results) add a shorter task, the token counts, the ranges and how it was measured.

## Record what working looks like

When a flow is quicker to show than to explain, show it to your agent.

https://github.com/user-attachments/assets/83f50998-8aed-4c2e-a027-909c985cc7eb

In the clip, a coding agent starts `ayme capture`, a person records a flow on a to-do app while the Recorder lists each step, and the agent writes Page Objects and a passing test from the recording.

Open your app and walk through a flow. ayme records every page you visit, every interaction, and what changed after each one. Your coding agent turns that into Page Objects and a Playwright test in your project. The recording stays on your machine.

Your agent can write them as ayme Page Objects, so it can call what you recorded with the `ayme` command. [ayme capture](docs/guide/guides/recorder.md) covers the commands, the controls, where recordings go, and the limits.

Given the same nine-step flow on a GitHub repository page, Claude Code wrote Page Objects and a passing test from a recording in about half the time:

| What the agent got                                   | Time to a passing test | Runs with a failed test run | Cost  |
| ---------------------------------------------------- | ---------------------- | --------------------------- | ----- |
| The steps in writing, to explore with Playwright MCP | 91 s                   | 2 of 5                      | $0.41 |
| A recording from ayme capture                        | 47 s                   | 0 of 5                      | $0.39 |

Claude Code on Claude Sonnet 5.5, medians of 5 runs each, every run ending with a passing test; the time ranges overlap by one run. A script made the recording. Measured once, on 23 Nov 2026, on a Mac against live github.com, with the Recorder of ayme 0.3. [The write-up](https://github.com/ayme-labs/ayme/issues/1358#issuecomment-7098192006) has each run and the method.

## Documentation

Read the docs at [ayme-labs.github.io/ayme/docs](https://ayme-labs.github.io/ayme/docs/), or start here on GitHub from the [documentation index](docs/guide/README.md). Moving from 0.4? See [Upgrade](docs/guide/upgrade.md).

## Your data stays with you

ayme runs on your machine. It has no backend and no account, and it sends nothing to ayme. Your coding agent reads your app's Page Objects through the `ayme` command, on your machine, and a recording from `ayme capture` stays there too.

## License

ayme is open source under the [MIT License](LICENSE). Bundled third-party code keeps its original license; see each package's `THIRD_PARTY_NOTICES.txt`. The ayme name and logos are not covered by it: see [TRADEMARKS.md](packages/design-system/TRADEMARKS.md).
