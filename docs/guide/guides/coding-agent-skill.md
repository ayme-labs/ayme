# Coding agent skills

The skills ayme ships for your coding agent, and what each one is for.

Install one with the [`skills` CLI](https://github.com/vercel-labs/skills), from your project's root:

```bash
npx skills add "ayme-labs/ayme#main" --skill ayme
```

`#main` installs from the branch ayme is released from. Without it, the CLI installs from the development branch, whose skills can be ahead of the packages on npm. Name the skill with `--skill`, once for each skill you want. Without it, the CLI also offers the skills this repository uses for its own development.

With the packages at `@next` ([Install](../start/install.md#packages)), install the skills from `dev` instead, so they match:

```bash
npx skills add "ayme-labs/ayme#dev" --skill ayme
```

## `ayme`

Sets up ayme in your project, as [Connect an agent](connect-an-agent.md#set-up-your-project) lists: the packages and your `ayme` folder. The agent then exposes one of your existing Page Object Actions and calls it with the `ayme` command, beside its browser automation: Playwright CLI, Playwright MCP, agent-browser or Chrome DevTools MCP. After setup, it helps the agent design your Page Object Models and run your Page Object Tools. [Read the `ayme` skill](https://github.com/ayme-labs/ayme/blob/main/skills/ayme/SKILL.md).

## `ayme-capture`

Records a flow while you drive your app, then turns the recording into Playwright page objects and a test that replays the flow. It can also write an automation that does the flow with new data and asks you before each step that can't be undone. It asks once whether to write them as ayme page objects, whose actions the `ayme` command offers your agent as tools and the Inspector shows on the page, and keeps your answer in `ayme/CONVENTIONS.md`. [ayme capture](recorder.md) covers recording itself. [Read the `ayme-capture` skill](https://github.com/ayme-labs/ayme/blob/main/skills/ayme-capture/SKILL.md).

## `product-surfaces`

Lists who uses your product and where they meet it, such as a UI, an API, a CLI or emails, in `ayme/product-surfaces/`. It also reviews a branch or a pull request by what each of those users will notice, with before and after views. It works with or without ayme. [Read the `product-surfaces` skill](https://github.com/ayme-labs/ayme/blob/main/skills/product-surfaces/SKILL.md).

## `ayme/CONVENTIONS.md`

What you settled for how ayme and its skills work in your repository. Each skill reads it first, and it overrides the skill's defaults. The opening part holds for every skill, and each skill has a section of its own, `ayme`, `Recorder` or `Product surfaces`, where it writes what you settle for later runs. The skills never write credentials or real data there. [The `ayme` folder](ayme-folder.md) lists what else the folder holds.
