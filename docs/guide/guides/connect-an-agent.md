# Connect an agent

How to let Claude Code, Codex, Cursor or another coding agent call your Page Object Tools with the `ayme` command, beside the browser automation it already uses.

## How it works

Your agent starts a Session: the `ayme` command, connected to the browser its own browser automation drives, such as Playwright CLI, Playwright MCP or agent-browser. The Session runs your project's Page Objects in Node, on your project's own Playwright, so nothing of ayme has to be in your app.

The agent then reads the screen and acts through your Page Objects: `ayme page-objects` shows the Page Objects on the screen, `ayme tools` lists their tools, and `ayme call` runs one. Its browser automation does everything else: snapshots, clicks outside your Page Objects, navigation, and answering dialogs.

The [`ayme` skill](coding-agent-skill.md#ayme) teaches your agent these commands, and how to connect ayme and its browser automation to one browser.

## Set up your project

Paste this into your coding agent:

```text
Install the ayme skill with `npx skills add "ayme-labs/ayme#main" --skill ayme`, then set up ayme in this project so you can call my Page Objects.
```

The agent asks before it installs or changes a package. These are the steps it takes:

1. Install the `ayme` command, `@ayme-dev/cli`, and Playwright as dev dependencies. The command supports Playwright 1.62 to 1.65, and the quotes keep npm to that range:

   ```sh
   npm install -D @ayme-dev/cli "@playwright/test@>=1.62 <1.66"
   ```

   Then add `@ayme-dev/ayme` as a dev dependency at the same version as `@ayme-dev/cli`, which `npm ls @ayme-dev/cli` prints: `npm install -D @ayme-dev/ayme@<version>`. When a version does not fit, the command does not start, and says which version to install.

   The command compiles your Page Object Models with your project's own TypeScript, at a version [Install](../start/install.md#supported-versions) lists. If your project has none, install it: `npm install -D typescript`. With TypeScript 7, also install `@typescript/typescript6`.

2. Keep your [Page Object Models](ayme-page-objects.md) in the [`ayme` folder](ayme-folder.md), and list them in `ayme/page-objects.ts`. Its default export is an array of your Page Object classes:

   ```ts
   // ayme/page-objects.ts
   import type { AymeOptions } from "@ayme-dev/ayme";

   import { ProjectsPage } from "./pom/ProjectsPage";

   export default [ProjectsPage] satisfies AymeOptions["pageObjects"];
   ```

3. For `ayme open`, which starts its own browser, install Chromium for your project's Playwright once:

   ```sh
   npx playwright install chromium
   ```

Then ask your agent to call one of your Page Object Tools, and to confirm the effect in your app.

## What the agent sees

`ayme page-objects` on a page with a `ProjectsPage` that holds a collection of `ProjectRow`:

```text
Tab t1: Projects (http://localhost:5173/projects)
ProjectsPage
  projects:
    - ProjectRow po1
        name: text: Launch plan
    - ProjectRow po2
        name: text: Q4 survey
This screen has 3 Page Object Tools: ayme -s=default tools lists them with their parameters.
```

A call names the tool, and the Page Object by its id:

```sh
ayme call ProjectRow.rename --params '{"id": "po1", "args": {"name": "Launch plan v2"}}'
```

It answers with whether the page settled, what the action returned, the URL when the action changed it, and how the Page Objects on the page changed. The [Inspector](inspector.md) shows the same, and every call your agent makes.

## Sessions

- **Names.** Each Session has a name: `default`, unless the agent passes `-s=<name>`. Two agents in one project folder each use a name of their own. `ayme list` lists the Sessions of the folder.
- **Edits.** A Session builds your Page Objects when it starts, and again a moment after you save an edit, so it never needs a restart. When a rebuild fails, it keeps the Page Objects it has, and `ayme page-objects` and `ayme tools` print the error until a build succeeds.
- **Tabs.** ayme works on the browser tab your agent's automation last made active, and names it on the first line of what it prints, such as `Tab t1`.
- **The end.** `ayme close` ends a Session, and closes the browser when `ayme open` opened it. `ayme detach` ends a Session started with `ayme attach` and leaves the browser running.

## Dialogs

ayme never answers a dialog: your agent answers it with its browser automation. When a dialog opens while an action runs, the action stops there, and the agent checks the page before its next step. A dialog the action answers itself at once, as a Playwright test does, does not stop it.

## Limits

- Chromium only, on the Playwright versions [Set up your project](#set-up-your-project) names.
- From your Playwright Test config, a Session uses only `testIdAttribute`, `actionTimeout` and `navigationTimeout`. It reads them when it starts, so a change to the config applies from the next Session. An action gets no `baseURL`, fixtures or login from the config.
- A Session turns focus emulation on for each tab it works on, so that an action works the same on a tab in the background. While a Session is connected, an app that reacts to being hidden does not react.
