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

The agent asks before it installs or changes a package. It adds to your project:

- `@ayme-dev/cli`, `@ayme-dev/ayme` at the same version, and Playwright, as dev dependencies. The `ayme` command supports Playwright 1.62 to 1.66.
- TypeScript, if your project has none, at a version [Install](../start/install.md#supported-versions) lists. The command compiles your Page Object Models with it.
- The [`ayme` folder](ayme-folder.md), with your [Page Object Models](ayme-page-objects.md) in `ayme/pom/` and the page classes listed in `ayme/page-objects.ts`.
- A `#pom/*` import alias in `package.json`, and `tsc --noEmit -p ayme` in your type check, which checks the whole folder.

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
- **Edits.** A Session builds your Page Objects when it starts, and again after each edit you save, so it never needs a restart. `ayme page-objects`, `ayme tools` and `ayme call` wait until your last edit is built, so a command run right after an edit answers from it. After 10 seconds they answer from the Page Objects the Session has, and [say so](../reference/errors.md#while-a-session-runs). When a rebuild fails, it keeps the Page Objects it has, and `ayme page-objects` and `ayme tools` print the error until a build succeeds.
- **Tabs.** ayme works on the browser tab your agent's automation last made active, and names it on the first line of what it prints, such as `Tab t1`.
- **The end.** `ayme close` ends a Session, and closes the browser when `ayme open` opened it. `ayme detach` ends a Session started with `ayme attach` and leaves the browser running.

## Dialogs

ayme never answers a dialog: your agent answers it with its browser automation. When a dialog opens while an action runs, the action stops there, and the agent checks the page before its next step. A dialog the action answers itself at once, as a Playwright test does, does not stop it.

## Limits

- Chromium only, on the Playwright versions [Set up your project](#set-up-your-project) names.
- From your Playwright Test config, a Session uses only `testIdAttribute`, `actionTimeout`, `navigationTimeout`, `baseURL` and `locateOnlyVisible` (Playwright 1.66 and later). It reads them when it starts, so a change to the config applies from the next Session. When your config has several Playwright projects, they must agree on `testIdAttribute`, `actionTimeout` and `navigationTimeout`. When they do not agree on `baseURL` or `locateOnlyVisible`, `ayme open` starts without that option and says so. A Session started with `ayme attach` uses neither, as Playwright cannot set them on a browser that is already running. Without a `baseURL`, an action that goes to a relative URL [fails](../reference/errors.md#while-a-session-runs). An action gets no fixtures or login from the config.
- A Session turns focus emulation on for each tab it works on, so that an action works the same on a tab in the background. While a Session is connected, an app that reacts to being hidden does not react.
