# Upgrade

What to change in your project when you move to a new release of ayme.

## From 0.5 to 0.6

### Change your code

- **An `@ayme.action` that returns a Page Object**, alone or in an array: `ayme open` and `ayme attach` no longer start a Session when `ayme/page-objects.ts` neither lists the returned class nor reaches it through the models it lists. Up to 0.5 the Session started, and the returned Page Object silently had no tools. The error names the action and the class:

  ```text
  Page Object Action ProjectsPage.openNewProjectDialog returns NewProjectDialog, which is not listed in ayme/page-objects.ts, and no class listed there reaches it.
  ```

  For a dialog, a row or another part of a page, declare it on the model that shows it, with [`@ayme.child`](guides/ayme-page-objects.md#aymechild), or `@ayme.collection` for a list:

  ```ts
  @ayme.child
  get newProjectDialog() {
    return new NewProjectDialog(this.page.getByRole("dialog"));
  }
  ```

  For a page, list its class in `ayme/page-objects.ts`.

- **Two Page Object classes with one name**: an array an action returns now counts for the rule that a model reaches no two classes of one name. If the build says `reaches two different classes named "Row"`, rename one.

- **An `@ayme.action` on an overloaded method**: the build now fails. Up to 0.5 such a method silently became no tool.

  ```text
  Page Object Action TasksPage.addTask is overloaded; only a method without overloads can be a Page Object Action.
  ```

  Give the method one signature, or take `@ayme.action` off it. The mark counts on a class your model extends too: when your model overrides that method with one of its own, take the mark off the base class's method, and the model's own stays a tool.

- **An `@ayme.action` whose name is not an identifier**, such as `"archive-item"()`: the build now fails. Up to 0.5 it silently became no tool.

  ```text
  Page Object Action TasksPage."archive-item" is not named by an identifier; only a method with an identifier name can be a Page Object Action.
  ```

  Rename the method, for example to `archiveItem`.

- **`EXCLUDE_ATTRIBUTE` from `@ayme-dev/ayme`**: `@ayme-dev/ayme` no longer exports it, so TypeScript reports `has no exported member 'EXCLUDE_ATTRIBUTE'`, and a Session whose Page Objects import it does not start: `does not provide an export named 'EXCLUDE_ATTRIBUTE'`. Write the attribute's name, `"data-ayme-exclude"`, in its place. The attribute works as before: an element that carries it, and everything inside it, stays out of what ayme reads and acts on.

## From 0.4 to 0.5

In 0.5, ayme runs only beside your app: a Session of the `ayme` command runs your Page Objects for a coding agent, as in 0.4. Everything that ran ayme inside your app's page is gone. [Connect an agent](guides/connect-an-agent.md) shows the setup.

From 0.5, every `@ayme-dev` package is open source under the [MIT License](https://github.com/ayme-labs/ayme/blob/main/LICENSE). Up to 0.4, `@ayme-dev/ayme` was under FSL-1.1-ALv2, and the versions already on npm keep the license they were published under.

### Before you upgrade

0.5 has no replacement for these. If your project relies on one, stay on 0.4.

- **ayme in your app's page**, through its framework, its bundler or `createAyme` from `@ayme-dev/ayme`, and with it Page Object Tools for an agent or your own code there, such as an in-app assistant, through WebMCP publication or `ayme.tools`.
- **The Inspector's panel in your app's page**, and its Demo Mode. A Session's Inspector opens in a window or in your Agent App's chat.
- **The page tools and Custom Tools** for an agent in your page, such as `snapshot`, `click` and `fill_form`.
- **Peeks**, the views of your app's state in the Inspector.
- **The Goal Loop**, which drove the page toward a goal with a decision model.

### 1. Change the packages

1. Uninstall the packages 0.5 no longer has, if your project has them. Their last version is 0.4.0:

   ```sh
   npm uninstall @ayme-dev/vue @ayme-dev/react @ayme-dev/svelte @ayme-dev/angular @ayme-dev/unplugin-ayme @ayme-dev/webmcp @ayme-dev/inspector
   ```

   A Session refuses a page that still runs ayme 0.4, through one of them or through `createAyme`: `This document runs ayme's in-page module 0.4.0; this host is 0.5.0.`

2. Bring `@ayme-dev/cli`, `@ayme-dev/ayme` and `@ayme-dev/mcp`, whichever your project has, to 0.5 at once. Keep each in the dependency section it is in: `npm install <package>@<version>`, without `-D`.

### 2. Update the skills

The 0.4 skills teach your agent to put ayme into your app. Install them again: each command replaces the skill, and drops the files 0.5 no longer has.

```sh
npx skills add "ayme-labs/ayme#main" --skill ayme
npx skills add "ayme-labs/ayme#main" --skill ayme-capture
```

Skip the second if your project has no `ayme-capture` skill.

### 3. Remove ayme from your app

Run your type-check and your app's build. They report every use of what 0.5 no longer has: imports from the packages you uninstalled, entries of `@ayme-dev/ayme` it dropped, such as `/server` and `/absent`, and names it no longer exports, such as `createAyme` and `createPage`. Delete each, with the code that uses it. Keep `AymeOptions`: `ayme/page-objects.ts` uses it.

Where one of these is reported, change it instead:

- **`testIdAttribute`, `actionTimeout` and `navigationTimeout` of `createPage`**: set them in the `use` block of your Playwright config, which sets them on a test's `page` and on a Session's Tabs.
- **`loading`, `page_changed` or `changes_before` on a Page Object Tool's answer**, read through `createAyme` from `@ayme-dev/ayme/playwright`: the answer is now `{ settled, result?, url?, changes? }`, as an agent gets it. A full load's URL is in `url`. A failed call fails with the action's error, whose `changes` says how the Page Object Tree changed. See [A Page Object Tool's answer](reference/ayme.md#a-page-object-tools-answer).
- **`ref` on a Run's Interaction**: read `member`, the path of the Page Object member whose locator the call acted on, such as `ListPage.items[1].nameButton`.
- **`group !== "peek"` over `ayme.tools.list()`**: drop the condition, since no tool has that group now.
- **The `include` option of `createPomCompiler`**, and the `absentEntry`, `includeLine` and `injectedImport` of the compiler it returns: drop them. The compiler now always compiles a Page Object Model to code that registers it, so a build that should carry no ayme must not import your Page Object Models.

Then delete what ayme added to your build config and your server:

- **Vite and Nuxt**: the `ayme()` plugin from `@ayme-dev/unplugin-ayme/vite`, in `vite.config.ts` or in `vite.plugins` of `nuxt.config.ts`. With Nuxt, also `@ayme-dev/vue` in `build.transpile`.
- **Next.js**: the `@ayme-dev/unplugin-ayme/turbopack-loader` rule, and the `turbopack.resolveAlias` entries for `@ayme-dev/ayme`, `@ayme-dev/ayme/internal` and `@ayme-dev/react`.
- **Angular**: `ayme.plugin.mjs`, and its two entries in `angular.json`: in the `plugins` of the build target's `options` and of its `development` configuration. `ng add` also switched the build and serve targets to `@angular-builders/custom-esbuild`. If no other plugin is left, uninstall it and switch the targets back, such as to `@angular/build:application` and `@angular/build:dev-server`.
- **Your server**: the route or dev-server plugin that mounts `createDecisionEndpoint`, and the TypeSafe or OpenRouter key it read, if nothing else uses it.
- **WebMCP**: the polyfill or the Chrome flag you loaded for it.

### 4. Check it works

Open a Session on your app, list the tools, and close it:

```sh
npx ayme open <url>
npx ayme tools
npx ayme close
```

`ayme tools` lists the tools of the Page Objects on that page. When one is missing, see [A Page Object has no tools](reference/errors.md#a-page-object-has-no-tools).

## From 0.3 to 0.4

Moving from 0.3 to 0.5, do these steps first, then [From 0.4 to 0.5](#from-04-to-05). They leave out what 0.5 removes anyway. To stay on 0.4, follow the [0.4 Upgrade page](https://github.com/ayme-labs/ayme/blob/ayme-v0.4.0/docs/guide/upgrade.md) instead.

In 0.4, one package, `@ayme-dev/cli`, provides one command, `ayme`. A coding agent reaches your Page Objects through a Session: `ayme` connected to the browser that the agent's browser automation drives, such as Playwright CLI, Playwright MCP or agent-browser. Pairing with a page that ships ayme is gone, and so are the Agent Connection, the init script, served Page Objects, and the App Processes that offered your server's state to an agent.

### 1. Change the packages

1. Uninstall `@ayme-dev/mcp` 0.3, and its global install if you have one. It provides the old `ayme`, which `npx ayme` can run instead of the new one:

   ```sh
   npm uninstall @ayme-dev/mcp
   npm uninstall -g @ayme-dev/mcp
   ```

   From 0.4, `@ayme-dev/mcp` only installs the `ayme` command of `@ayme-dev/cli`. Install it again at the new version only to keep an Inspector in your Agent App's chat, as step 2 says.

2. Install `@ayme-dev/cli`, Playwright and, if your project has none, TypeScript, as [Set up your project](guides/connect-an-agent.md#set-up-your-project) shows.
3. Delete the `ayme-recorder` skill from your project. It is called `ayme-capture` now, and [From 0.4 to 0.5](#2-update-the-skills) installs it.

### 2. Change your agent's settings

- **The old `ayme mcp` in your agent's MCP configuration**: the server that runs `npx --no -p @ayme-dev/mcp ayme mcp`, or `npx -y @ayme-dev/mcp@<version> mcp`, in `.mcp.json`, `.codex/config.toml`, `.cursor/mcp.json` or wherever you registered it. Remove it, or set `<version>` to the new version to keep the new [`ayme mcp`](guides/inspector.md#in-your-agent-apps-chat-ayme-mcp), which shows a Session's Inspector in your Agent App's chat and gives the agent no tools. Do this before you delete the init script: the 0.3 server writes the script again each time it starts.
- **The init script**: delete `ayme/init-script.js`. In `ayme/.gitignore`, delete the line `init-script.js`, and the comment above it that starts `# ayme mcp writes`. Delete the file if nothing else is left in it.
- **The browser automation's settings for the init script**: `initScript`, `bypassCSP` and the `local-network-access` permission in a Playwright MCP or Playwright CLI config file, such as `.playwright/cli.config.json`, and agent-browser's `--init-script` flag. Playwright MCP needs a fixed debugging port instead, as the `ayme` skill's [Browser automation tools](https://github.com/ayme-labs/ayme/blob/main/skills/ayme/references/browser-automation-tools.md#playwright-mcp) shows.

### 3. Use the new commands

Change the commands in your scripts and notes:

| Before                                                               | Now                                                                                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `ayme mcp`, then `ayme_connect` and a link that pairs the page       | `ayme open [url]` or `ayme attach --cdp=<url>`, which start a Session                                                    |
| The tools `page_objects`, `ayme_list_tools` and `ayme_call`          | `ayme page-objects`, `ayme tools` and `ayme call <tool> --params '<json>'`                                               |
| `ayme inspect` and `ayme_inspect`, for the paired page's Inspector   | [`ayme inspect`](guides/inspector.md#on-a-session-ayme-inspect), and `ayme mcp` for the Inspector in an Agent App's chat |
| `ayme mcp --page-objects <file>`                                     | Nothing: a Session runs the classes `ayme/page-objects.ts` lists. Make its default export the classes your file listed   |
| `ayme mcp --port <port>`, `ayme inspect --port <port>`               | Nothing: nothing pairs any more. To run several Sessions side by side, name each with `-s=<name>`                        |
| `ayme-recorder codegen <url>`                                        | `ayme capture <url>`                                                                                                     |
| `ayme-recorder codegen --cdp-endpoint <address>`                     | `ayme capture --cdp=<url>`                                                                                               |
| `ayme-recorder trace latest` or `ayme-recorder trace <recording-id>` | `npx playwright trace open ayme/recordings/<recording-id>/trace.zip`                                                     |
| `ayme-recorder trace <path>`, and other `trace` commands             | `npx playwright trace` with the same arguments                                                                           |
| `ayme-recorder install [browser]`, with any flags                    | `npx playwright install` with the same arguments, or `npx playwright install chromium` without any                       |
| `ayme-recorder --version`                                            | `ayme --version`                                                                                                         |

### 4. What works differently

- **A Session runs your Page Object Actions on your project's Playwright**, not on a copy of it inside your page. From your Playwright Test config, it uses only the options [Limits](guides/connect-an-agent.md#limits) names, and none of your fixtures. Without an `actionTimeout` there, a Playwright call that names no timeout gives up after 5 seconds, where 0.3 gave up after 1 second.
