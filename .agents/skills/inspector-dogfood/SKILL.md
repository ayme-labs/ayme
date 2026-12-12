---
name: inspector-dogfood
description: >
  Verify a change to the Inspector by driving the Inspector itself: a
  Session of the `ayme` command runs the panel's own Page Objects on another
  Session's Inspector window, beside Playwright CLI. Use when a change
  touches `packages/inspector`, and before showing an Inspector change to
  the user.
---

# Dogfooding the Inspector

Two Sessions run side by side. The app's Session runs the inspector-fixture
app's Page Objects and serves its Inspector window. The dogfooding Session,
started in `apps/inspector-fixture/dogfood`, opens that window as its Tab and
runs the Inspector's own Page Object, which
`apps/inspector-fixture/dogfood/ayme/page-objects.ts`
lists: `ayme page-objects` shows the panel in the Page Object Tree,
`ayme tools` lists its Page Object Tools, and `ayme call` drives it.
Playwright CLI, attached to the dogfooding Session's browser, opens the
panel's shadow root and does what no tool does, such as pressing a run card's
Run button.

Driving the panel the way an agent drives it finds what the unit and
end-to-end tests miss: a tool that is not live, a click the panel swallows,
noise in the Page Object Tree, an answer that reports no change after you saw
the page change.

## Procedure

Work in a persistent Devbox shell (`devbox shell`), so Node and pnpm are the
versions the scripts expect. Pass `-s=dogfood-app` to the app's Session and
`-s=dogfood` to the dogfooding Session and to Playwright CLI on every command,
so this run's sessions stay apart from other agents' on this machine.

1. **Define the commands, and build what the Sessions load.** These shell
   functions, the same in zsh and bash, run the fixture's scripts from any
   folder of the checkout: `ayme` runs this checkout's build of the `ayme`
   command in the fixture's folder, the app's project; `ayme_dogfood` runs it
   in `dogfood/`, the dogfooding project; `playwright_cli` runs Playwright CLI
   at the version the fixture pins.

   ```sh
   root=$(git rev-parse --show-toplevel)
   ayme() { pnpm -s -C "$root/apps/inspector-fixture" ayme "$@"; }
   ayme_dogfood() { pnpm -s -C "$root/apps/inspector-fixture" ayme:dogfood "$@"; }
   playwright_cli() { pnpm -s -C "$root/apps/inspector-fixture" playwright-cli "$@"; }
   ```

   The `ayme` scripts run the build of `packages/cli`, which serves the
   Inspector window from the Inspector's build. Build it now, and again after
   every change under `packages/inspector`:

   ```sh
   pnpm -C "$root" exec turbo run build --filter=@ayme-dev/cli --concurrency=2
   ```

   Done when Turbo reports every task successful. A `pnpm install` before
   the first build warns `Failed to create bin at …/node_modules/.bin/ayme`:
   the scripts run the built file directly, so the warning does not matter.

2. **Serve the fixture on a port of its own.** Other threads serve their own
   apps on this machine. `! lsof -tiTCP:4791 -sTCP:LISTEN` exits 0 when port
   4791 is free and 1, printing the owner's process id, when it is taken.
   When it is free, start the server in the background:

   ```sh
   pnpm -C "$root/apps/inspector-fixture" dev --port 4791 --strictPort &
   ```

   Note the server's process id: `lsof -tiTCP:4791 -sTCP:LISTEN` prints it.
   You stop it by that id at the end.

3. **Start the app's Session, and read its window's address.**

   ```sh
   ayme -s=dogfood-app open http://127.0.0.1:4791/
   ayme -s=dogfood-app inspect
   ```

   `inspect` prints the window's address, `http://127.0.0.1:<port>/inspector`.

4. **Start the dogfooding Session on that window, and open the panel's
   root.**

   ```sh
   ayme_dogfood -s=dogfood open <window address>
   playwright_cli -s=dogfood attach --cdp=<browser address>
   playwright_cli -s=dogfood run-code --filename=dogfood/openPanelRoot.js
   ```

   `<browser address>` is the one `ayme_dogfood open` prints. The window
   mounts its panel in a closed shadow root, which the Inspector's Page
   Object, finding the panel with plain CSS, cannot reach;
   [openPanelRoot.js](../../../apps/inspector-fixture/dogfood/openPanelRoot.js)
   adds an init script to Playwright CLI's connection and reloads the Tab, so
   the root is open on that load and every later one, a reload or a remount
   of the panel included, while Playwright CLI stays attached. Done when
   `ayme_dogfood -s=dogfood page-objects` shows `Inspector` with its
   `navigator` and `runs`.

5. **Drive the panel, and read each answer.** Read
   `ayme_dogfood -s=dogfood page-objects` before each call that takes an
   `id`: the ids are the Session's, and a page load gives new ones.
   `ayme_dogfood -s=dogfood tools` lists the Inspector Page Object's tools
   with their parameters, some for parts the window does not show, such as
   `LayoutMenu.choose` and `Inspector.collapse`: those time out. Tools appear
   and go as views open and close, such as the `RunCard` tools once a run
   card opens, and that is a check in itself. A tool's input goes in
   `--params`, as one JSON object, in the shape its listed parameters give:
   `{"id": "<id>", "args": {…}}` when they name `id`, the arguments alone
   otherwise. A call without `--params` passes the tool none.

   Below, "`<tool>` with `<json>`" means
   `ayme_dogfood -s=dogfood call <tool> --params '<json>'`. Cover at least:

   - **Switch lenses**: `Navigator.showLens` with
     `{"id": "<Navigator's id>", "args": {"name": "Tools"}}`, and
     `Navigator.search` with
     `{"id": "<Navigator's id>", "args": {"query": "addItem"}}`.
   - **Switch the theme**: `ThemeSwitch.choose` with `{"choice": "Dark"}`,
     then `{"choice": "System"}`.
   - **Open a run card and run a tool from the panel**: `Inspector.tool` with
     `{"name": "ListPage.addItem"}` opens the card; `RunCard.fill` with
     `{"id": "<RunCard's id>", "args": {"args": {"text": "Milk"}}}` fills its
     form. `RunCard.fillJson` with
     `{"id": "<RunCard's id>", "args": {"text": "{\"text\": \"Milk\"}"}}`
     fills the JSON editor instead and leaves the card on it, where
     `RunCard.fill` then times out: use one of the two per card. Press Run with
     `playwright_cli -s=dogfood click "getByRole('button', { name: 'Run', exact: true })"`:
     the Inspector's Page Object has no action that presses Run
     (`RunCard.run` is a plain method), so no tool does.
   - **Run a tool as an agent**: `ayme -s=dogfood-app call ListPage.countItems`
     runs on the app's Session; its Run shows in the window under the
     `ayme-command` Caller.
   - **Read the Runs**: `RunsView.showAll` with `{"id": "<RunsView's id>"}`,
     then `ayme_dogfood -s=dogfood page-objects`. The `runs: RunsView` entry
     holds each Run's Caller, arguments, Interactions, and its result or
     error.
   - **Read the panel's own structure**: `ayme_dogfood -s=dogfood page-objects`
     shows it under `Inspector`; `playwright_cli -s=dogfood snapshot` shows
     the whole window.

   Done when each of these has run and you have read its answer against what
   the window shows.

6. **Read every answer as a finding.** A tool that is missing means its Page
   Object member is not visible, or its parameters have no schema. An answer
   with no change after a change you saw means the page settled before the
   panel finished. `page-objects` showing `Inspector` with none of its parts,
   `tools` listing only `Inspector`'s own three, and a call by an earlier id
   answering "it is not on the page", after a load means the panel's root is
   closed: Playwright CLI detached before that load. Attach it again and run `openPanelRoot.js` again,
   as in step 4.

7. **Stop what you started, by name and by id**:

   ```sh
   playwright_cli -s=dogfood detach
   ayme_dogfood -s=dogfood close
   ayme -s=dogfood-app close
   kill <server's process id>
   ```

   Done when `ayme list` and `ayme_dogfood list` name no Session and
   `! lsof -tiTCP:4791 -sTCP:LISTEN` exits 0.

## What each Session sees

- The window shows the app's Session: its Runs from the panel and from
  `ayme -s=dogfood-app call`. The dogfooding Session's own calls are Runs of
  the dogfooding Session, which no window here shows.
- A method of the Inspector's Page Object that is not an action, such as
  `RunCard.run`, has no tool, and neither has an action whose parameters
  have no schema. Use Playwright CLI for those.
- The panel's root stays open only while Playwright CLI stays attached: the
  init script belongs to its connection. After it detaches, the page already
  loaded keeps its open root; the next load closes it.

[dogfood.spec.ts](../../../apps/inspector-fixture/tests/dogfood.spec.ts) runs
the same setup as a test. `docs/guide/guides/connect-an-agent.md` covers
Sessions.
