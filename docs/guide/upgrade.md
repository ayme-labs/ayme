# Upgrade

What to change in your project when you move to a new release of ayme.

## From 0.4 to 0.5

0.5 removes Peeks, the Goal Loop, the page tools and Custom Tools, WebMCP publication, the packages that put ayme into your app through its framework or its bundler, and ayme in your app's page: `createAyme` and `createPage` from `@ayme-dev/ayme`, and the `@ayme-dev/inspector` package. A coding agent reaches your Page Objects through a Session, as in 0.4: [Connect an agent](guides/connect-an-agent.md) shows the setup.

From 0.5, every `@ayme-dev` package is open source under the [MIT License](https://github.com/ayme-labs/ayme/blob/main/LICENSE). Up to 0.4, `@ayme-dev/ayme` was under FSL-1.1-ALv2, and the versions already on npm keep the license they were published under.

### 1. Change the packages

1. Uninstall the framework package and the build plugin, if your project has them. Their last versions are 0.4.0, and each depends on `@ayme-dev/ayme` 0.4.0 exactly:

   ```sh
   npm uninstall @ayme-dev/vue @ayme-dev/react @ayme-dev/svelte @ayme-dev/angular @ayme-dev/unplugin-ayme
   ```

   A Session refuses a page that still runs ayme 0.4, through one of them or through `createAyme`: `This document runs ayme's in-page module 0.4.0; this host is 0.5.0.`

2. Uninstall `@ayme-dev/webmcp` and `@ayme-dev/inspector`, if your project has them. Their last versions are 0.4.0. The `ayme` command carries the Inspector:

   ```sh
   npm uninstall @ayme-dev/webmcp @ayme-dev/inspector
   ```

3. Bring every other `@ayme-dev/*` package your project has to 0.5 at once: `@ayme-dev/cli`, `@ayme-dev/ayme` and `@ayme-dev/mcp`. Keep each in the dependency section it is in: `npm install <package>@<version>`, without `-D`.

### 2. Delete what no longer works

From your app's code and build:

- **The framework packages' calls**: `AymeProvider` (Vue, React), `useAyme` and `usePageObject` (Vue, React, Svelte), and `provideAyme`, `injectAyme` and `injectPageObject` (Angular).
- **ayme in your app's page**: `createAyme` and `createPage` from `@ayme-dev/ayme`, with the `createAyme` options `pageFactory`, `inspector`, `ignore` and `pageObjects`, the `ayme.start()` call, and every use of the runtime it returned: `ayme.tools`, `ayme.runs` and `ayme.pom`. Also the types `Ayme`, `AymePage`, `AymePom`, `AymeTools` and `CreatePageOptions`. `AymeOptions` stays, for `ayme/page-objects.ts`. In a Playwright test, [`createAyme`](reference/ayme.md#createayme) from `@ayme-dev/ayme/playwright` runs your Page Objects over the test's `page`, with the same `ignore` and `pageObjects` options and the same `tools`, `runs` and `pom`; its `start()` resolves with the function that stops it. `createPage`'s `testIdAttribute`, `actionTimeout` and `navigationTimeout` move to the `use` block of your Playwright config, which sets them on a test's `page` and on a Session's Tabs.
- **The Inspector in your page**: `mountInspector` and its options, `dogfood` among them, from `@ayme-dev/inspector`, the `@ayme-dev/inspector/external` entry, and `inlineInspectorContract` from `@ayme-dev/ayme/inspector`. A Session's Inspector opens in a window or in your Agent App's chat: see [Inspector](guides/inspector.md).
- **The build plugin**, which compiled your Page Object Models into your app's build. Nothing compiles a Page Object Model for your app's build now. To keep ayme out of a build, leave it out of your app's code.
  - Vite: the `ayme` import from `@ayme-dev/unplugin-ayme/vite` and its `ayme()` call, in `vite.config.ts` or in `vite.plugins` of `nuxt.config.ts`. With Nuxt, also delete `@ayme-dev/vue` from `build.transpile`.
  - Next.js: the `@ayme-dev/unplugin-ayme/turbopack-loader` rule, and the `turbopack.resolveAlias` entries for `@ayme-dev/ayme`, `@ayme-dev/ayme/internal` and `@ayme-dev/react`, which point at `absent` entries.
  - Angular: `ayme.plugin.mjs`, and its two entries in `angular.json`: in the `plugins` of the build target's `options` and in the `plugins` of its `development` configuration. `ng add` also installed `@angular-builders/custom-esbuild` and switched the build and serve targets to its `application` and `dev-server` builders. If no other plugin is left, uninstall it and switch the targets back to the builders they had, such as `@angular/build:application` and `@angular/build:dev-server`.
- **Imports of `@ayme-dev/ayme/absent`**, an entry 0.5 no longer has.
- **The `include` option of `createPomCompiler`** from `@ayme-dev/ayme/compiler`, and the `absentEntry`, `includeLine` and `injectedImport` of the compiler it returns. It now always compiles a Page Object Model to code that registers it, where 0.4 compiled a stand-in unless `include` was `true`. A build that should carry no ayme must not import your Page Object Models.
- **Peeks**: every `ayme.peek`, `usePeek` (React, Vue), `peek` (Svelte) and `injectPeek` (Angular), and the `PeekRead` and `PeekResult` types. A filter on `group !== "peek"` over `ayme.tools.list()` stops compiling, because no tool has that group now: drop the condition.
- **The Goal Loop**: the `goalLoop` option, wherever ayme starts, and `decisionEndpoint`, `DecisionEndpointError` and the types `Handover`, `DecisionRequest`, `DecisionResponse`, `DecisionEndpointErrorCode`, `DecisionEndpointOptions` and `GoalLoopDecisionFunction`.
- **`customTools` and `navigate`** in `createAyme`, with the router function you passed to `navigate`.
- **`BuiltInTools`, `ToolInput` and `ToolResult`**, types `@ayme-dev/ayme` no longer exports.
- **WebMCP publication**: the `webMCP` option of `createAyme`, `ayme.webMCP` with its `publicationStatus`, `subscribe` and `retryPublication()`, the types `AymeWebMcp`, `AymeWebMcpOptions` and `AymeWebMcpPublicationStatus`, every import from `@ayme-dev/webmcp`, such as `startWebMcpPublication` and its `WebMcp*` types, the `@ayme-dev/webmcp/testing` helpers in your tests, and the WebMCP polyfill or Chrome flag you loaded for it. The Inspector's WebMCP pill goes with it.
- **`InspectorPublication`** and the `publication` field of `InspectorState`, from `@ayme-dev/ayme/inspector`.
- **`ref` on a Run's Interactions.** Read `member`: the path of the Page Object member whose locator the call acted on, such as `ListPage.items[1].nameButton`. An Interaction's `ref` is gone; `elementKey` names its element for the Inspector's highlight, beside a member read from a collection. An Interaction on a locator no member handed out has `locator` alone.
- **`INSPECTOR_PAGE_RENDERING_ATTRIBUTE`**, which `@ayme-dev/inspector` no longer exports.
- **Demo Mode**: an object as the `inspector` option of `createAyme`, such as `{ demo: true }`, `{ demo: false }` or `{}`, the `demo` option of `mountInspector`, and the `InspectorOptions` type of `@ayme-dev/ayme`. Calls run at full speed.

From your server:

- **The Decision Endpoint**: the route or dev-server plugin that mounts `createDecisionEndpoint` from `@ayme-dev/ayme/server`, an entry 0.5 no longer has, the `CreateDecisionEndpointOptions` type, and the TypeSafe or OpenRouter key it read, if nothing else uses it.

### 3. What has no replacement

- **Integrating ayme into your app through its framework or its bundler.**
- **Page Object Tools in your app's page**, for an agent or your own code there, such as an in-app assistant, through WebMCP publication or `ayme.tools`.
- **The Inspector's panel in your app's page.** A Session's Inspector opens in a window or in your Agent App's chat.
- **The page tools and Custom Tools for an agent in your page**: `snapshot`, `click`, `hover`, `type`, `fill`, `check`, `uncheck`, `select_option`, `fill_form`, `press_key`, `navigate`, `navigate_back`, `navigate_forward`, `reload` and `generate_locator`.
- **Peeks**, the views of your app's state in the Inspector.
- **The Goal Loop**, which drove the page toward a goal with a decision model.

### 4. What works differently

- **A Page Object Tool answers every Caller as it answers an agent**: `{ settled, result?, url?, changes? }`, where `result` is what the action returned and `changes` is how the Page Object Tree changed. A full load's URL is in `url`, where it was in `loading`, and `page_changed` and `changes_before` are gone. A failed call fails with the action's error, whose `changes`, when present, says how the Page Object Tree changed. A Run records the same: its `result`, or, for a failed Run, its `changes`. See [A Page Object Tool's answer](reference/ayme.md#a-page-object-tools-answer).

## From 0.3 to 0.4

In 0.4, one package, `@ayme-dev/cli`, provides one command, `ayme`. A coding agent reaches your Page Objects through a Session: one running ayme connected to the browser that the agent's browser automation drives, such as Playwright CLI, Playwright MCP or agent-browser. The Session runs your Page Objects in Node, on your project's own Playwright, so nothing of ayme has to be in your app. [Connect an agent](guides/connect-an-agent.md) shows the setup.

From 0.4, `@ayme-dev/mcp` only installs that same `ayme` command. Of what its `ayme mcp` did, only showing an Inspector in your Agent App's chat is left. The Agent Connection, pairing, the init script, served Page Objects and App Processes are gone.

### 1. Change the packages

1. Uninstall `@ayme-dev/mcp`, or keep it and bring it to 0.4 in step 3. From 0.4 it only installs the `ayme` command of `@ayme-dev/cli`. At 0.3 it provides the old `ayme`, which `npx ayme` can run instead of the new one, and so does a global install:

   ```sh
   npm uninstall @ayme-dev/mcp
   npm uninstall -g @ayme-dev/mcp
   ```

2. Install `@ayme-dev/cli`, Playwright and, if your project has none, TypeScript, as [Set up your project](guides/connect-an-agent.md#set-up-your-project) shows.
3. Bring every `@ayme-dev/*` package your project has to the version of `@ayme-dev/cli`, at once: `@ayme-dev/ayme`, your framework package (`@ayme-dev/react`, `@ayme-dev/vue`, `@ayme-dev/svelte` or `@ayme-dev/angular`), `@ayme-dev/unplugin-ayme`, `@ayme-dev/inspector`, `@ayme-dev/webmcp` and `@ayme-dev/mcp`. Keep each in the dependency section it is in: `npm install <package>@<version>`, without `-D`. `npm ls` lists the packages you have. Then rebuild and restart your app.

   npm does not warn about a package you leave at 0.3. The framework packages, the build plugin and the Inspector each depend on `@ayme-dev/ayme` at exactly their own version, so one left at 0.3 brings its own `@ayme-dev/ayme` 0.3, and your page runs that. A Session refuses such a page: `This document runs ayme's in-page module 0.3.0; this host is 0.4.0.`

4. Install the skills again. The recorder's skill is now called `ayme-capture`, so delete the `ayme-recorder` skill from your project too:

   ```sh
   npx skills add "ayme-labs/ayme#main" --skill ayme
   npx skills add "ayme-labs/ayme#main" --skill ayme-capture
   ```

### 2. Delete what no longer works

From your app's code:

- **`agentConnection`**, wherever ayme starts: `createAyme`, `AymeProvider`, `useAyme` or `provideAyme`.
- **`placement`** in the `inspector` option. `inspector: true` turns on the panel in the page, and `inspector: { demo: true }` turns on Demo Mode. Where you used `{ placement: "external" }`, use the panel, or [`ayme inspect`](guides/inspector.md#on-a-session-ayme-inspect) on a Session. Left in code that TypeScript does not check, `{ placement: "external" }` now turns on the panel in the page.
- **ayme on your server, for Peeks**: a `createAyme({ agentConnection: true }).start()` in Next.js's `instrumentation.ts` or in a Nuxt server plugin, and every module that adds a Peek on the server. On the server, `createAyme().start()` from `@ayme-dev/ayme` now starts nothing, and `ayme.peek` adds nothing. Peeks you add in components stay, and so does `@ayme-dev/ayme/playwright` in your tests.
- **`callers.aymeMcp`**, if your code compares a Run's Caller with it. No Run has that Caller now, and `"ayme-mcp"` is no longer a `BuiltInCaller`.
- **Imports from `@ayme-dev/mcp/client` and `@ayme-dev/mcp/process`**, and the `startAgentConnection` calls they provided.
- **`AgentConnectionOptions`**, a type `@ayme-dev/ayme` no longer exports.

From your project's files and your agent's settings:

- **The old `ayme mcp` in your agent's MCP configuration**: the server that runs `npx --no -p @ayme-dev/mcp ayme mcp`, or `npx -y @ayme-dev/mcp@<version> mcp`, in `.mcp.json`, `.codex/config.toml`, `.cursor/mcp.json` or wherever you registered it. On 0.4 that command starts the new [`ayme mcp`](guides/inspector.md#in-your-agent-apps-chat-ayme-mcp), which shows a Session's Inspector in your Agent App's chat and gives the agent no tools. Keep it for that, with `<version>` at 0.4, or remove it. Change it before you delete the init script: the 0.3 server writes the script again each time it starts.
- **The init script**: delete `ayme/init-script.js`. In `ayme/.gitignore`, delete the line `init-script.js`, and the comment above it that starts `# ayme mcp writes`. Delete the file if nothing else is left in it.
- **The browser automation's settings for the init script**: `initScript`, `bypassCSP` and the `local-network-access` permission in a Playwright MCP or Playwright CLI config file, such as `.playwright/cli.config.json`, and agent-browser's `--init-script` flag. Playwright MCP needs a fixed debugging port instead, as the `ayme` skill's [Browser automation tools](https://github.com/ayme-labs/ayme/blob/main/skills/ayme/references/browser-automation-tools.md#playwright-mcp) shows.

### 3. Use the new commands

| Before                                                                                                                                         | Now                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ayme mcp`, then `ayme_connect` and a link that pairs the page                                                                                 | `ayme open [url]` or `ayme attach --cdp=<url>`, which start a Session                                                                                                                                                 |
| The tools `page_objects`, `ayme_list_tools` and `ayme_call`                                                                                    | `ayme page-objects`, `ayme tools` and `ayme call <tool> --params '<json>'`                                                                                                                                            |
| `ayme inspect` and `ayme_inspect`, which gave the address of the paired page's Inspector; `ayme_inspect` also showed it in an Agent App's chat | `ayme inspect`, which prints the address of a Session's Inspector, to open in any browser, and `ayme mcp`, which shows it in an Agent App's chat; see [`ayme inspect`](guides/inspector.md#on-a-session-ayme-inspect) |
| `ayme mcp --page-objects <file>`                                                                                                               | Nothing: a Session runs the classes `ayme/page-objects.ts` lists. Make its default export the classes your file listed. A Session builds it for Node, so everything it imports must load in Node                      |
| `ayme mcp --port <port>`, `ayme inspect --port <port>`                                                                                         | Nothing: nothing pairs any more. To run several Sessions side by side, name each with `-s=<name>`                                                                                                                     |
| `ayme-recorder codegen <url>`                                                                                                                  | `ayme capture <url>`                                                                                                                                                                                                  |
| `ayme-recorder codegen --cdp-endpoint <address>`                                                                                               | `ayme capture --cdp=<url>`                                                                                                                                                                                            |
| `ayme-recorder trace latest` or `ayme-recorder trace <recording-id>`                                                                           | `npx playwright trace open ayme/recordings/<recording-id>/trace.zip`                                                                                                                                                  |
| `ayme-recorder trace <path>`, and other `trace` commands such as `trace actions`                                                               | `npx playwright trace` with the same arguments, such as `npx playwright trace open <path>`                                                                                                                            |
| `ayme-recorder install [browser]`, with any flags                                                                                              | `npx playwright install` with the same arguments, or `npx playwright install chromium` without any                                                                                                                    |
| `ayme-recorder --version`                                                                                                                      | `ayme --version`                                                                                                                                                                                                      |

To start, open a Session as the `ayme` skill's [Browser automation tools](https://github.com/ayme-labs/ayme/blob/main/skills/ayme/references/browser-automation-tools.md) shows for your browser automation, then run `ayme tools` to see what your Page Objects offer.

### 4. What has no replacement

- **Pairing with a page that ships ayme.** No coding agent reaches the ayme inside your app. It reaches your Page Objects through a Session, which runs them itself. An agent that runs in the page reaches the page's tools through [WebMCP publication](https://github.com/ayme-labs/ayme/blob/webmcp-v0.4.0/docs/guide/guides/publish-tools.md).
- **Peeks for an agent.** A Peek exists only while `inspector` is on where ayme starts: you run it in the Inspector, and your app's code can run it through `ayme.tools`. ayme gives it to no agent.
- **Reading your server's state.** App Processes are gone: no Node process of your app offers anything to an agent.

### 5. What works differently

- **In a Session, your Page Object Actions run on your project's Playwright library**, not on ayme's own in-page version of it. From your Playwright Test config, the Session uses only `testIdAttribute`, `actionTimeout` and `navigationTimeout`, and none of your fixtures: see [Limits](guides/connect-an-agent.md#limits). It finds the config in your project folder itself; the build plugin's `playwright` option does not apply to it. If the config fails to load, or its projects set different values for one of the three, `ayme open` and `ayme attach` stop and say why. Without an `actionTimeout` in the config, a Playwright call that names no timeout gives up after 5 seconds, where the in-page version gave up after 1 second.
- **The Inspector in your app is rearranged, and shows less while WebMCP is off.** A Page lens replaces the Structure lens, and the Model lens lists your Page Object Models only. The Custom Tools, the Browser Tools and the Page Structure show only while [WebMCP publication](https://github.com/ayme-labs/ayme/blob/webmcp-v0.4.0/docs/guide/guides/publish-tools.md) is on, and it is off unless you turn it on. See [The lenses](guides/inspector.md#the-three-lenses).
- **ayme never answers a dialog.** Your browser automation answers it. When an action stops at a dialog, check what changed on the page before you continue. See [Dialogs](guides/connect-an-agent.md#dialogs).
- **Over Playwright in Node, a call that starts a full load answers later.** It lasts until its action returns, and answers with what the action returned or fails with what it threw, as in a Session. [A Page Object Tool's answer](reference/ayme.md#a-page-object-tools-answer) says more.
- **`@ayme-dev/inspector/external` shows a Session's Inspector**, as `ayme inspect` and `ayme mcp` serve it, and no longer a paired page's. If you hosted the old external Inspector yourself, use `ayme inspect` or `ayme mcp` instead.
- **An edit to your Page Objects takes effect without a restart.** The Session rebuilds them and swaps them in between Runs. See the Edits item in [Sessions](guides/connect-an-agent.md#sessions).
