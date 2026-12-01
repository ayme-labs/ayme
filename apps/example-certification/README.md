# Example certification

The end-to-end certification that every framework's example app runs, written once. Each example's `playwright.config.ts` and spec are short calls into it, plus the example's framework-only tests. What the certification checks, and why every framework runs it, is on the [framework integrations page](../../docs/framework-integrations.md#example-app).

## Config

`certificationConfig` from `@ayme-dev/example-certification/config` builds an example's Playwright config: a free port kept across Playwright's workers, and the app's server for the run's mode. The example supplies only the command that serves it on that port. Against the dev server, a global setup loads the counter page and `/other` once before the tests, so no test pays for the dev server's first compile of a page.

`certificationConfig` takes `counterPath` for an app whose counter page is not `/`; it sets `AYME_E2E_COUNTER_PATH`, which the builders and the dev server warm-up read.

The environment selects the mode, so an example has one config and its `test:e2e:*` scripts set the variables its `webServer` honours:

| Variable                     | Selects                             |
| ---------------------------- | ----------------------------------- |
| `AYME_E2E_SERVER=production` | the production build instead of dev |
| `AYME_E2E_RENDER=spa`        | the SPA instead of server rendering |

## Tests

From `@ayme-dev/example-certification/tests`, each builder defines plain Playwright tests, one assertion story each:

- `serverRenderTests()`: the server-rendered counter and its initial publication status on repeated requests, or no counter in SPA mode.
- `counterTests({ CounterPage, navigation?, inspector? })`: the published schemas, an undecorated subclass, ayme's own tools, the Page Object called from the app and through Playwright, an agent reaching it through WebMCP publication (it reads the Page Object Tree with `page_objects`, then runs `CounterPage.increment` and gets its short answer), unmount and remount, the answer to a `click` that starts a full page load, to `navigate` to another page, to `navigate_back` from it and to `reload`, that page's published tools, and, with `navigation`, client navigation away and back. With `inspector: true`, for a page that mounts the Inspector, the tests wait for it to mount; the caller passes `server === "dev"` where the app mounts it only in development.
- `devRebuildTests({ counterModePath })`: on the dev server only, editing `CounterMode.ts` rebuilds the published schema. Call it last: it edits a source file, and the dev server rebuilds after it.
- `test`: Playwright's `test`, failing on page errors, console errors and hydration warnings. Every builder except the dev rebuild uses it, and so do an example's own tests; their other specs use `exampleTest`, Playwright's `test` unchanged. A framework that logs hydration statistics in development, such as Angular, names them with `test.use({ hydrationStatistics: /regexp/ })` so they are not counted as a warning.

Tools are called through the recording WebMCP driver from `@ayme-dev/webmcp/testing`. An app that ships ayme is reached through WebMCP publication only, so that is the one channel the certification checks.

## e2e

The React example runs the certification through [e2e](https://e2e.com)
beside Playwright. Its `e2e.config.ts` and `tests/*.e2e.ts` use these entries:

- `@ayme-dev/example-certification/e2e/config` provides
  `certificationConfig({ command, counterPath? })`. The command serves the app
  on `{port}`, a free port the runner picks. Dev-server tests allow more time
  for publication because the first page triggers the compile.
- `@ayme-dev/example-certification/e2e/tests` provides `counterTests`,
  `devRebuildTests`, `exampleTest` and `test`. It uses the same WebMCP recording
  driver. An init script records the page's console calls and uncaught errors
  in session storage, so its checks see reports the page itself makes while
  that storage survives on the app's origin. Browser diagnostics such as
  a failed request are checked by Playwright. The cases that execute the
  app's Page Object on a Playwright `Page` or test server rendering also
  stay with Playwright.
- `@ayme-dev/example-certification/e2e/inspector` drives the example's
  Inspector smoke test through e2e's `screen`, which reaches the Inspector's
  closed shadow root.

## Counter contract

The builders drive this DOM, which each example renders on `/`, or the app's `counterPath`, beneath its runtime owner, with publication enabled:

- a `region` named `Counter`, holding the `output` with the count, starting at `0`, and the buttons `Increment` and `Call Page Object`, which increments through the Page Object;
- a `status` named `Publication`, reading `Publication: <state>`;
- a button `Unmount counter` that removes the region, which then reads `Mount counter` and mounts a new one;
- a link `Full page load` to `/other`, a page reading `Other page without Page Objects.`, which the browser loads as a new document, never through the client router; `/other` runs the runtime too, so it publishes ayme's own tools;
- with `navigation`, a link to a page without Page Objects and a link back.

The Page Object Models live in the example's own source, because the build plugin compiles them only from there:

- `CounterMode.ts`: `export type CounterMode = "single" | "double";`
- `CounterPage.ts`: an `@ayme` class whose `increment` action, marked without a description, clicks the `Increment` button, its child `incrementButton` (the WebMCP check reads its focus in the short answer), and whose `setMode(mode: CounterMode)` action is "Set counter mode metadata.";
- `SubCounterPage.ts`: `export class SubCounterPage extends CounterPage {}`, undecorated, registered by the counter beside `CounterPage`.
