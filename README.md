# ayme

ayme turns the Page Object Models from your Playwright tests into tools that coding agents and your own app can call in the running page.

![The ayme playground with the Inspector open on its Page lens](docs/guide/images/inspector-page.png)

<!--
Reserved for the Goal Loop clip, added once it is recorded.
-->

## With and without ayme

The same tasks on [Formbricks](https://github.com/formbricks/formbricks), a real survey app, done by Claude Code through three browser interfaces, each alone and with the `ayme` command beside it. With ayme, the agent also has a Session connected to the same browser, which runs [the lab app's Page Objects](apps/lab-formbricks/ayme), and ayme's skill. Ten runs each; every cell is the median, with the lowest and highest in parentheses.

Rename a survey, change its question, save it and confirm the summary page:

| Browser interface              | Passes   | Wall time            | Tool calls  | Tokens, input and output | Tokens, all                 | Cost                     |
| ------------------------------ | -------- | -------------------- | ----------- | ------------------------ | --------------------------- | ------------------------ |
| Playwright MCP                 | 10 of 10 | 21.7 s (16.4 – 33.7) | 11 (9 – 13) | 1,271 (1,163 – 2,001)    | 143,469 (116,868 – 184,600) | $0.073 ($0.065 – $0.112) |
| Playwright MCP, with ayme      | 10 of 10 | 13.9 s (11.6 – 17.8) | 4 (3 – 6)   | 783 (670 – 1,043)        | 91,355 (73,034 – 130,173)   | $0.025 ($0.023 – $0.037) |
| Playwright CLI, with its skill | 10 of 10 | 16.6 s (14.0 – 18.7) | 4 (3 – 6)   | 740 (674 – 853)          | 107,761 (84,235 – 150,347)  | $0.044 ($0.041 – $0.051) |
| Playwright CLI, with ayme      | 10 of 10 | 16.0 s (13.6 – 19.6) | 4 (4 – 6)   | 822 (791 – 1,054)        | 117,221 (116,617 – 164,902) | $0.031 ($0.029 – $0.038) |
| agent-browser, with its skill  | 10 of 10 | 13.3 s (9.4 – 16.4)  | 4 (3 – 7)   | 827 (620 – 1,106)        | 81,745 (62,905 – 151,962)   | $0.039 ($0.034 – $0.061) |
| agent-browser, with ayme       | 10 of 10 | 13.1 s (11.9 – 14.6) | 4 (3 – 4)   | 747 (668 – 799)          | 93,335 (74,572 – 101,031)   | $0.027 ($0.025 – $0.035) |

Sign in, create a survey from scratch, name it and set its question, save it, close the share dialog, open the survey again, change its question, save it and confirm the summary page:

| Browser interface              | Passes   | Wall time            | Tool calls   | Tokens, input and output | Tokens, all                 | Cost                     |
| ------------------------------ | -------- | -------------------- | ------------ | ------------------------ | --------------------------- | ------------------------ |
| Playwright MCP                 | 10 of 10 | 49.0 s (44.3 – 54.2) | 33 (29 – 36) | 2,818 (2,480 – 3,026)    | 495,466 (306,041 – 633,399) | $0.169 ($0.148 – $0.201) |
| Playwright MCP, with ayme      | 10 of 10 | 30.1 s (28.3 – 44.3) | 9 (7 – 12)   | 1,419 (1,355 – 1,672)    | 187,646 (145,395 – 245,103) | $0.060 ($0.054 – $0.085) |
| Playwright CLI, with its skill | 10 of 10 | 59.3 s (48.5 – 83.4) | 17 (13 – 22) | 1,977 (1,675 – 2,886)    | 390,374 (305,099 – 598,718) | $0.106 ($0.084 – $0.156) |
| Playwright CLI, with ayme      | 10 of 10 | 31.5 s (27.6 – 41.6) | 9 (6 – 10)   | 1,279 (1,081 – 1,389)    | 245,469 (170,223 – 269,854) | $0.060 ($0.047 – $0.065) |
| agent-browser, with its skill  | 10 of 10 | 49.6 s (37.5 – 85.6) | 12 (11 – 14) | 1,759 (1,543 – 1,913)    | 246,396 (210,434 – 300,406) | $0.082 ($0.069 – $0.095) |
| agent-browser, with ayme       | 10 of 10 | 29.5 s (27.7 – 50.3) | 7 (6 – 10)   | 1,228 (1,134 – 1,703)    | 160,746 (137,940 – 221,694) | $0.056 ($0.045 – $0.068) |

Measured on 2026-11-29 on GitHub-hosted Ubuntu runners, at [`22fb731`](https://github.com/ayme-labs/ayme/commit/22fb7318f1b10e15a3b755df0357ec4b05520dd7), the head of the pull request that adds the `ayme` command, with Claude Code 2.1.326 on Sonnet (`claude-sonnet-5-5`) at medium effort, on Formbricks at the lab overlay [`8abe0b4`](https://github.com/ayme-labs/formbricks/tree/8abe0b4276d1e3aa25e40d5360ce59cd6e7a5bf2). Time, tokens, cost and calls are the task's alone: each run first gets the agent ready in a message of its own, which is not counted. Tokens, input and output, are the agent's own input and output tokens. Tokens, all, add the reads and writes of its prompt cache, which carries the page state and tool results from turn to turn. The cost is Claude Code's own figure. The full results, with every version a rerun must match, are in the dated summaries of [the first task](apps/eval-formbricks/summaries/2026-11-29-hosted-runner/summary.md) and [the second](apps/eval-formbricks/summaries/2026-11-29-hosted-runner-sign-in-create-and-revise-survey/summary.md); [the eval](apps/eval-formbricks/README.md) reruns them and lists the earlier ones.

## What you can do with it

- **Drive your app from your coding agent.** Claude Code, Codex, Cursor or another coding agent calls your Page Object Actions with the `ayme` command, beside the browser automation it already uses, such as Playwright MCP, Playwright CLI or agent-browser, while you develop.
- **Hand the page a goal.** An agent in the page says "invite Ada as an admin", and the Goal Loop works the page toward it in small steps, each one judged by Jev, TypeSafe's decision model, instead of the agent's own LLM.
- **Build an in-app assistant.** An onboarding assistant inside your app gets your Page Object Actions and the page state as its tools, so it works the page while the user watches. A checklist's "Show me how" button can run the same actions directly. See [Build an in-app assistant](docs/guide/guides/in-app-assistant.md).

## How it works

You mark a Page Object Model and the actions to expose. A coding agent runs them with the `ayme` command, which runs your Page Objects in Node on your project's Playwright, beside the agent's browser automation, with nothing of ayme in your app. Built into your app with the build plugin, they also reach agents in the browser, as an experiment, through WebMCP, the browser's way of offering tools on a page:

- **Page Object Tools**: your marked actions, such as `ProjectsPage.createProject`, with `page_objects`, which reads the Page Objects on the page. Both kinds of agent get them; a coding agent reads the Page Objects with `ayme page-objects`.
- **Browser Tools**: built-in operations on the page, such as `click` and `fill`, aimed at what `snapshot` shows. Only agents in the browser get them: a coding agent drives the page with its own browser automation.
- **Custom Tools**: operations of your own on one element, such as highlighting it for the user. Only agents in the browser get them too.

While you develop, the Inspector also shows **Peeks**: app state the page does not show, such as a store. No agent reads them. See [`ayme.peek`](docs/guide/reference/ayme.md#aymepeek).

The **Goal Loop** runs on top of them: `goal` takes a goal in natural language and lets Jev pick one operation per step until the goal is met or it needs the agent. Jev is reached through a **Decision Endpoint**, one route in your backend, or in your dev server while you develop, that adds your TypeSafe or OpenRouter key.

The **Inspector** shows your Page Objects, what the agent sees and the tools it can call, and runs them by hand: as a panel in your page, or in a window of its own for the `ayme` command.

![The Inspector's Tools lens listing Page Object Tools and Browser Tools](docs/guide/images/inspector-tools.png)

## Install

```sh
npm install @ayme-dev/ayme @ayme-dev/vue # or react, svelte
npm install -D @ayme-dev/unplugin-ayme @playwright/test
```

On Angular, `ng add @ayme-dev/angular` sets everything up. Then mark a Page Object Model:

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
    await this.page.getByRole("textbox", { name: "Project name" }).fill(name);
    await this.page.getByRole("button", { name: "Create" }).click();
  }
}
```

The quickstart for [Vue](docs/guide/start/quickstart-vue.md), [React](docs/guide/start/quickstart-react.md), [Svelte](docs/guide/start/quickstart-svelte.md) or [Angular](docs/guide/start/quickstart-angular.md) takes it from there to your agent calling `ProjectsPage.createProject`. A coding agent can do the setup for you with the `ayme` skill, one of the [coding agent skills](docs/guide/guides/coding-agent-skill.md) ayme ships.

## Documentation

Read the docs at [ayme-labs.github.io/ayme/docs](https://ayme-labs.github.io/ayme/docs/), or here on GitHub, starting from the [documentation index](docs/guide/README.md). The index lists every page in reading order: what ayme is, install and the quickstarts first, then the guides, one page per framework, the reference and troubleshooting. GitHub renders the pages in place, and the links between them work.

## Your data stays with you

ayme runs in your app and on your machine. It has no backend and no account, and it sends nothing to ayme. Your app's content leaves it in three ways, all set up by you: a coding agent you connect reads the page's Page Objects through the `ayme` command, which runs on your machine; with WebMCP publication on, an in-browser agent calls your Page Object, Browser and Custom Tools (never Peeks); and each Goal Loop step goes from your own Decision Endpoint, with your key, to the model provider you chose.

## License

ayme is [Fair Source](https://fair.io), licensed under the
[Functional Source License, Version 1.1, ALv2 Future License](LICENSE)
(FSL-1.1-ALv2). You may use, modify, and redistribute it for any purpose other
than a Competing Use, including in your own applications and products. Each
version becomes available under the Apache License 2.0 two years after its
release.

The recorder is the exception: `@ayme-dev/cli` and the recorder's source in
`packages/recorder/` and `packages/recorder-window/` are under the
[MIT License](packages/cli/LICENSE).

Bundled third-party code keeps its original license; see each package's
`THIRD_PARTY_NOTICES.txt`.
