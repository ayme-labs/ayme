# Install

Which packages ayme publishes, what each one owns, and which versions of each framework, Node.js, Playwright and TypeScript ayme supports.

## Packages

| Package                   | Owns                                                                                                                                                                   | Install                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `@ayme-dev/ayme`          | The decorators, the runtime and `createAyme`. See [`@ayme-dev/ayme`](../reference/ayme.md).                                                                            | Always                        |
| `@ayme-dev/vue`           | Starting ayme in a Vue app and Page Objects in components. See [Vue](../frameworks/vue.md).                                                                            | Vue, Nuxt                     |
| `@ayme-dev/react`         | Starting ayme in a React app and Page Objects in components. See [React](../frameworks/react.md).                                                                      | React, Next.js                |
| `@ayme-dev/svelte`        | Starting ayme in a Svelte app and Page Objects in components. See [Svelte](../frameworks/svelte.md).                                                                   | Svelte, SvelteKit             |
| `@ayme-dev/angular`       | `ng add`, starting ayme in an Angular app and Page Objects in components. See [Angular](../frameworks/angular.md).                                                     | Angular                       |
| `@ayme-dev/unplugin-ayme` | Compiling Page Object Models and their tool schemas into the browser build, for Vite, the Angular CLI and Turbopack. See [Build plugin](../reference/build-plugin.md). | Always, as a dev dependency   |
| `@ayme-dev/webmcp`        | Publishing the tools through WebMCP, for agents that run in the browser. See [Publish tools](../guides/publish-tools.md).                                              | With the `webMCP` option      |
| `@ayme-dev/inspector`     | The in-page panel. See [Inspector](../guides/inspector.md).                                                                                                            | Optional, as a dev dependency |
| `@ayme-dev/cli`           | The `ayme` command: your Page Object Tools for a coding agent, beside its browser automation, and ayme capture. See [Connect an agent](../guides/connect-an-agent.md). | Optional, as a dev dependency |
| `@ayme-dev/mcp`           | The same `ayme` command as `@ayme-dev/cli`, which it installs, for a project that has the package from 0.3. See [Upgrade](../upgrade.md).                              |

`@ayme-dev/ayme` bundles what it needs from ayme's internal packages and from playwright-lite, so you never install those. `@playwright/test` is not an ayme package; install it as a dev dependency for the `Page` and `Locator` types. Keep all ayme packages on the same version. The framework packages, the build plugin and the Inspector each depend on `@ayme-dev/ayme` at exactly their own version, so one at another version brings a second copy of ayme into your app, and npm does not warn about it. The `ayme` command also runs Page Objects only with the `@ayme-dev/ayme` of its own version.

Each [framework page](../README.md#frameworks) has the install command for its framework, and the quickstarts start with it: [Vue](quickstart-vue.md), [React](quickstart-react.md), [Svelte](quickstart-svelte.md) and [Angular](quickstart-angular.md).

## Supported versions

These are ayme's own floors; each framework's own requirements still apply on top, such as the Node.js and TypeScript versions a new Angular or SvelteKit major needs.

CI tests each lower bound together with the current release, except the
TypeScript floor, which comes from a one-time check.
These are compatibility floors, not security advice: follow each framework's
own support policy for which releases still receive fixes.

| Dependency         | Supported                                | Notes                                                                                                                                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React              | 18.0 and 19                              | Client rendering, server rendering and hydration.                                                                                                                                                                                                                                                                               |
| Vue                | 3.2.0 and later                          | With TypeScript and `skipLibCheck: false`, Vue 3.2.0 to 3.2.38 report errors inside Vue's own declarations; use 3.2.39 or later, or `skipLibCheck: true`.                                                                                                                                                                       |
| Svelte             | 3.54 and later, 4 and 5                  |                                                                                                                                                                                                                                                                                                                                 |
| Angular            | 19 to 22                                 | Standalone applications; see the [Angular page](../frameworks/angular.md#limits).                                                                                                                                                                                                                                               |
| Next.js            | 16.0 and later                           | With the Turbopack loader; see the [build plugin reference](../reference/build-plugin.md#nextjs). Next.js 15 and webpack are not supported.                                                                                                                                                                                     |
| Nuxt               | 4.0.1 and later                          | With the Vite plugin, as in the [Nuxt example][nuxt-example]. Nuxt 3 is not supported.                                                                                                                                                                                                                                          |
| Vite               | 7 and 8                                  | The plugin is ESM-only, so the config must be loaded as ESM.                                                                                                                                                                                                                                                                    |
| Node.js            | 20.19 and later 20.x, or 22.12 and later | Nuxt 4.4.6 and later need Node.js 22.12, and Nuxt 4.5 needs 22.19, so a current Nuxt release needs Node.js 22.                                                                                                                                                                                                                  |
| `@playwright/test` | 1.29 to 1.65                             | For the types of Page Object Models that run in the browser; see [Playwright in the browser](../reference/playwright-in-the-browser.md). A Session and ayme capture need the versions [Set up your project](../guides/connect-an-agent.md#set-up-your-project) and [ayme capture](../guides/recorder.md#before-you-start) give. |
| TypeScript         | 5.4 to 7.x                               | Projects that build Page Object Models install TypeScript, and with TypeScript 7 also `@typescript/typescript6`. See [compiler API support](../reference/build-plugin.md#entries). Playwright 1.29's declarations need TypeScript 5.x.                                                                                          |

[nuxt-example]: https://github.com/ayme-labs/ayme/blob/main/apps/example-nuxt/README.md

The Next.js and Nuxt rows cover the behavior the examples test: server
rendering, hydration, tool publication, Page Object actions, removal and
remounting, in development and production.
