# Install

Which packages ayme publishes, what each one owns, and which versions of Node.js, Playwright and TypeScript ayme supports.

## Packages

| Package          | Owns                                                                                                                                                                   | Install                       |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `@ayme-dev/ayme` | The decorators and the runtime. See [`@ayme-dev/ayme`](../reference/ayme.md).                                                                                          | Always                        |
| `@ayme-dev/cli`  | The `ayme` command: your Page Object Tools for a coding agent, beside its browser automation, and ayme capture. See [Connect an agent](../guides/connect-an-agent.md). | Optional, as a dev dependency |
| `@ayme-dev/mcp`  | The same `ayme` command as `@ayme-dev/cli`, which it installs, for a project that has the package from 0.3. See [Upgrade](../upgrade.md).                              |

`@ayme-dev/ayme` bundles what it needs from ayme's internal packages, so you never install those. The `ayme` command carries the [Inspector](../guides/inspector.md). `@playwright/test` is not an ayme package; install it as a dev dependency for the `Page` and `Locator` types. Keep all ayme packages on the same version: the `ayme` command runs Page Objects only with the `@ayme-dev/ayme` of its own version.

## Supported versions

These are ayme's own floors.

CI tests the `@playwright/test` and TypeScript floors together with the
current release. No CI job runs on the Node.js floor yet:
[#1649](https://github.com/ayme-labs/ayme/issues/1649) decides it.
These are compatibility floors, not security advice: follow each dependency's
own support policy for which releases still receive fixes.

| Dependency         | Supported                                | Notes                                                                                                                                                                                                                                                                                      |
| ------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Node.js            | 20.19 and later 20.x, or 22.12 and later |                                                                                                                                                                                                                                                                                            |
| `@playwright/test` | 1.29 to 1.65                             | For the `Page` and `Locator` types of your Page Object Models, and for `@ayme-dev/ayme/playwright`. A Session and ayme capture need the versions [Set up your project](../guides/connect-an-agent.md#set-up-your-project) and [ayme capture](../guides/recorder.md#before-you-start) give. |
| TypeScript         | 5.4 to 7.x                               | Projects that build Page Object Models install TypeScript, and with TypeScript 7 also `@typescript/typescript6`. Playwright 1.29's declarations need TypeScript 5.x.                                                                                                                       |
