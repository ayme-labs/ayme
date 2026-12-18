# Install

Which packages ayme publishes, what each one owns, and which versions of Node.js, Playwright and TypeScript ayme supports.

Your coding agent installs them when it sets ayme up, and asks you first: [What is ayme](what-is-ayme.md#start-with-your-agent) has the prompt.

## Packages

| Package          | Owns                                                                                                                                                     | Install             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `@ayme-dev/ayme` | The decorators and the runtime. See [`@ayme-dev/ayme`](../reference/ayme.md).                                                                            | Always              |
| `@ayme-dev/cli`  | The `ayme` command: your Page Object Tools for a coding agent, `ayme inspect` and `ayme capture`. See [Connect an agent](../guides/connect-an-agent.md). | As a dev dependency |

`@ayme-dev/ayme` bundles what it needs from ayme's internal packages, so you never install those. `@playwright/test` is not an ayme package; install it as a dev dependency for the `Page` and `Locator` types. Keep all ayme packages on the same version: the `ayme` command runs Page Objects only with the `@ayme-dev/ayme` of its own version.

To try what the development branch `dev` holds, which the repository's home page describes, install each package at `@next`, such as `npm install @ayme-dev/ayme@next` and `npm install -D @ayme-dev/cli@next`. Every merge into `dev` publishes the packages under npm's `next` tag; an install without a tag keeps the last release.

## Supported versions

These are ayme's own floors. CI tests the `@playwright/test` and TypeScript floors together with the current release.

| Dependency         | Supported                                | Notes                                                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js            | 20.19 and later 20.x, or 22.12 and later |                                                                                                                                                                                                                                                 |
| `@playwright/test` | 1.29 to 1.66                             | For the `Page` and `Locator` types of your Page Object Models, and for `@ayme-dev/ayme/playwright`. The `ayme` command and `ayme capture` need 1.62 or newer, as [Set up your project](../guides/connect-an-agent.md#set-up-your-project) says. |
| TypeScript         | 5.4 to 7.x                               | Projects that build Page Object Models install TypeScript, and with TypeScript 7 also `@typescript/typescript6`. Playwright 1.29's declarations need TypeScript 5.x.                                                                            |
