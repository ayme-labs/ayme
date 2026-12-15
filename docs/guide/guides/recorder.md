# ayme capture

How to record a flow in your app with ayme capture and hand the recording to your coding agent.

ayme capture is the `ayme capture` command of the npm package `@ayme-dev/cli`, and the Recorder it starts. You click through a flow in your app, and it saves each step and what that step changed on the page. Your coding agent then turns the recording into Playwright page objects and a test, with the [`ayme-capture` skill](coding-agent-skill.md#ayme-capture).

For a first recording, follow [Hand a flow to your coding agent](#hand-a-flow-to-your-coding-agent), then [Record a flow](#record-a-flow). This page also covers the commands, the controls, where recordings go, the warnings and the limits.

The commands are written `npx ayme`, for a project that has `@ayme-dev/cli` in its `package.json`. Without it, run `npx @ayme-dev/cli` in its place.

## Before you start

- Run every command in your project's folder. The Recorder uses that project's Playwright and saves recordings there.
- The project needs `@playwright/test` installed, in a [supported version](#supported-playwright-versions): the Recorder runs on it, and the test your agent writes runs with it. The Recorder brings no Playwright and no browser of its own.
- Install Chromium once with Playwright's own `npx playwright install chromium`. The Recorder records in Chromium only.

### Supported Playwright versions

The Recorder needs Playwright 1.62 or newer, and is verified on 1.62 to 1.65.

- **Older than 1.62:** the Recorder does not start, and tells you the range.
- **Newer than 1.65:** it records if that version still has Playwright's own recorder, and warns that it may miss or misread an input.
- **No Playwright installed:** it does not start, and tells you how to install it.

## Hand a flow to your coding agent

With the `ayme-capture` skill installed, ask your agent to record a flow and say where it starts:

> Record the checkout flow from http://localhost:3000 and write a Playwright test for it.

The agent starts the Recorder at that address. Press **Record**, click through the flow, and press **Finish**. The agent reads the recording, proposes page objects and a test, and writes them once you agree.

You can also record first and hand the recording over afterwards. Run `ayme capture` yourself, then ask the agent to turn the recording into a test, and give it the path the terminal printed as `Recording package:`. Do not point it at `ayme/recordings/latest.yaml` instead: that file is a copy of the latest recording that was saved, so after a run that recorded nothing it still holds the one before.

## Commands

`npx ayme --help` lists every command and flag. `npx ayme --version` prints the installed version; it works only on its own, with no command or other flag.

### `ayme capture <url>`

Opens `<url>` in Chromium, with the Recorder beside it and a small toolbar on the page. Recording is off at first, so you can log in or get to your starting point. Press **Record** to start.

```sh
npx ayme capture http://localhost:3000
```

The terminal prints the Recorder's address, such as `Recorder UI: http://127.0.0.1:52011/`. When the recording is saved, it prints `Recording package: <path>`. When there was nothing to save, it prints `Recording was empty; no recording package was created.`

- `--headless`: runs Chromium without a window. Open the printed `Recorder UI` address in a browser to control the recording.
- `--start-recording`: starts recording before the page loads, so the recording and its trace include the first page load and its network requests. The page opens blank and then goes to `<url>`. Wait for it to open before you do anything: what you do on the blank page is not recorded. After **Clear**, the next recording starts from the page as it is then.
- `--load-storage <file>`: opens the page with the cookies and local storage from `<file>`, a Playwright storage state file. You get such a file from `--save-storage` here, from `npx playwright codegen --save-storage`, or from your project's own login setup (`context.storageState()`). If the file cannot be read or holds no storage state, the Recorder does not start.
- `--save-storage <file>`: when the Recorder ends, saves the browser's cookies and local storage to `<file>`, as `npx playwright codegen --save-storage` does.
  - It saves at each [end of a recording](#end-a-recording). It saves even if nothing was recorded, or if the recording itself could not be saved.
  - It cannot save if you quit the whole browser.
  - To save a login without recording anything: log in, then close the page or press Ctrl+C. **Finish** is offered only after **Record**.
  - If the file cannot be saved, the Recorder prints [a warning](#warnings).

### `ayme capture --cdp=<url>`

Records a Chromium that is already running, such as one you prepared by hand or one a script drives. Start that browser with its DevTools protocol open, for example with `--remote-debugging-port=9222`, and pass the address:

```sh
npx ayme capture --cdp=http://127.0.0.1:9222
```

- The browser must run on this machine. The address is `http://` or `ws://`, on `localhost`, a `127.x.x.x` address or `[::1]`.
- The browser must have exactly one page open. The Recorder records that page and does not navigate it.
- The Recorder does not open by itself. Open the printed `Recorder UI` address in any browser.
- What a script does in that browser is recorded like your own clicks and typing.
- The Recorder ends and saves as [any recording does](#end-a-recording), then removes its toolbar from the page and leaves the browser open.
- `--headless`, `--start-recording`, `--load-storage` and `--save-storage` do not apply here, and you cannot pass a URL as well.

## Record a flow

The Recorder has every control. The toolbar on the page has two: the button that records, stops and continues, and **Assert visibility**. Both always show the same state, so use whichever is closer.

![The Recorder's controls: Stop, Assert visibility (the eye), Clear and Finish](https://raw.githubusercontent.com/ayme-labs/ayme/main/docs/cli/images/recorder-controls.png)

The pictures on this page are from an earlier version: the settings button beside **Finish** is gone.

- **Record** starts recording. Wait until the button reads **Stop** before your first step. What you do before that is not recorded.
- **Stop** pauses. While paused you can use the page freely: nothing you do is recorded, and neither is anything the page changes in the meantime. Wait until the button reads **Continue recording**. A click you make before that is still recorded.
- **Continue recording** resumes the same recording.
- **Assert visibility** records that an element must be visible. Press it, then click the element. An outline shows which element a click would pick, and the click does not reach your app. Press the button again to leave without picking.
- **Clear** throws away the steps recorded so far and their warnings, so you can start over. Of the warnings printed before it, only the one that Playwright is newer than the Recorder is verified on still applies.
- **Finish** saves the recording, including your last step. You do not need to press **Stop** first.

After **Stop**, **Clear** or **Finish**, the Recorder may need a moment to finish the step in progress. Until it has, the window shows a status that starts with **Wrapping up**, the toolbar shows a spinner, and the buttons wait.

### What the window shows

The window lists what you record as you go.

![The Recorder during a recording: a page heading, the navigation, and each step with what it changed](https://raw.githubusercontent.com/ayme-labs/ayme/main/docs/cli/images/recorder-timeline.png)

- **Pages.** A heading with the page's address starts each Visit. A Visit starts when you press **Record**, when a new tab or window opens, and when a page goes to another site or another path. A reload, or a change of only the address's query or hash, stays in the same Visit.
- **Steps.** Each click, typed text, key press, dropdown choice and upload, with the element it acted on. Typed text shows while you type. A step named **Pressed** is a press your app acted on with no click on the pressed element after it, as when a list picks an option on the press and takes the list away before you let go, or a menu opens on the press and you let go on one of its items.
- **Changes.** Under each step, what it changed on the page: the elements that appeared, were removed or changed, with the old and new value of a changed one. They can show a moment after the step. A change of only the text cursor is not listed.
- **Changes without a step.** Something that changed without you doing anything, such as a banner that loaded late, shows as a row of its own.

Elements are named by their role and name, such as `button "Save"`, with more words when that alone would fit other elements on the page too.

When many elements of one role appear in or are removed from the same named element, such as the items of a list, they show as one row: `30 listitems`, with `25 removed from, 5 appeared in "Issues"`. Expand the row to see each of them.

Hover an element in the window to highlight it on the page. Hovering the element of a step also shows its Playwright locator, such as `getByRole('button', { name: 'Save' })`. If you have left that page, or the element is gone, the highlight shows everything on the current page that matches, so it can land on a look-alike.

### Leave steps out

To leave a step out of the recording, hover it and press **Discard**. You can do this at any time between **Record** and **Finish**, without pressing **Stop** first. A change without a step can be discarded the same way.

![A step hovered in the window, with Discard at its right](https://raw.githubusercontent.com/ayme-labs/ayme/main/docs/cli/images/recorder-entry-before-discard.png)

![The same step after Discard: struck through, its change hidden, with the undo icon at its right](https://raw.githubusercontent.com/ayme-labs/ayme/main/docs/cli/images/recorder-entry-discarded.png)

- A discarded step stays in the list, struck through, with its changes hidden. Its undo icon, **Restore**, brings it back.
- Discarding does not undo anything on the page. What you do next is recorded from the page as it is.
- Discarding does not remove the step from the trace, so it does not hide something you typed by mistake. The saved recording keeps a stub of the step that tells the agent to leave it out.
- Your discards survive **Stop** and **Continue recording**. **Clear** drops them with everything else.

## End a recording

Each of these ends the Recorder and saves what was recorded:

- press **Finish**,
- close the last recorded page,
- press Ctrl+C in the terminal,
- close the terminal, or lose the SSH session it runs in.

After an error that nothing in the Recorder caught while a recording runs, the Recorder tries to save what it has, prints the error and exits with code 1.

If recording never started, by **Record** or `--start-recording`, there is nothing to save.

Do not end by quitting the whole browser. The Recorder ends then too, but the recording can be saved without its trace, and `--save-storage` cannot save.

The Recorder always ends, even when the browser stops answering. It waits a few seconds, leaves out the steps that were not complete, and saves the rest. If the trace cannot be written either, it saves the recording without its trace after a minute.

## Record a logged-in app

The Recorder does not keep you logged in between recordings. Unless you use the storage flags, each `ayme capture <url>` opens a browser with no cookies and no local storage, and keeps nothing when it ends. To record an app that needs a login, do one of these:

- **Log in before you press Record.** Recording is off at first, so the login is not recorded.
- **Load a saved login** with `--load-storage <file>`. You get the file from `--save-storage <file>` (log in, then close the page or press Ctrl+C), from `npx playwright codegen --save-storage <file>`, or from your project's own login setup.
- **Record a browser that is already logged in**, with `ayme capture --cdp=<url>`.

## Where recordings are stored

Recordings go in your project's [`ayme` folder](ayme-folder.md), beside `package.json`:

```text
ayme/
  .gitignore                     keeps recordings out of git
  recordings/
    latest.yaml                  a copy of the latest package that was saved
    rec_<time>/
      package.yaml               the pages, the steps and what each changed
      trace.zip                  the Playwright trace of the recording
```

`package.yaml` is the file your agent reads. The [`ayme-capture` skill](https://github.com/ayme-labs/ayme/blob/main/skills/ayme-capture/SKILL.md#read-the-package) describes every field.

The first save creates `ayme/.gitignore`, which lists `recordings/` and itself. If the folder already has one, a save adds a `recordings/` line at its end. It leaves the file as it is when a line there already names the folder, such as `!recordings/` to commit recordings, and when it cannot write to the file; the recording is saved either way. A `recordings/` line keeps new recordings out of git. It cannot untrack recordings you have already committed.

### Trace

The trace is a standard Playwright trace. Open it with your project's own Playwright:

```sh
npx playwright trace open ayme/recordings/rec_20261113T195055354Z/trace.zip
```

It holds DOM snapshots and network requests, and no screenshots. Its list of actions shows the Recorder's own calls, not your steps. To find a step in the trace, use the position numbers the recording gives for it, as the [`ayme-capture` skill](https://github.com/ayme-labs/ayme/blob/main/skills/ayme-capture/SKILL.md#use-the-trace) describes.

## Warnings

A warning is a line in the terminal that starts with `Warning:`. The recording goes on. Most warnings come while the Recorder runs; some come as it ends.

A warning about one step names it by its id in the recording, such as `interaction_4`, because the recording does not mark the step. A warning about a change the page made by itself names it by its time and the step before it. If you ran `ayme capture` yourself, pass such a warning on to your agent with the recording, so that it checks that part against the trace.

- **Playwright is newer than the Recorder is verified on.** It may miss or misread an input. See [Supported Playwright versions](#supported-playwright-versions).
- **A step is recorded, but its list of changes may be incomplete.** Playwright reported the input in a form the Recorder does not read, or the page could not be read at that moment.
- **The page could not be read before or after a step.** The step is recorded with what Playwright reported of it. With no read after it, it lists no changes; typing lists those up to its last read that worked. With no read before it, it also names its element by its selector only. No other step lists what the missing read would have shown. A read that takes longer than the Recorder waits for it, as described under [Limits](#limits), counts as missing.
- **The page could not be read where a step picked its element.** An assertion then names its element by its selector only.
- **The page a step led to could not be read at first.** The step is recorded as ever. What that page showed right then is not in the recording.
- **A read of the page could not be kept.** No step starts or ends at that read. If the page changed by itself around it, the recording does not list that change. The warning gives the time of the read, and its position in the trace when the recording has position numbers. When recording resumed at that read after a pause, the page may have loaded again, so the recording names its elements anew from the next read on.
- **The page could not be read where a Visit starts in the recording.** The Visit's first picture, its `baselineTree`, is empty.
- **A step's changes could not be fully worked out.** The step is recorded with its changes, but an element the page re-created may be under another ref in them, or listed as removed and added. The same can happen to a change the page made by itself, and to a Visit's `baselineTree`.
- **A step's changes cannot be listed in the Recorder.** It shows the step without them. The recording has them.
- **A step has no list of changes.** The Recorder could not work out what the step changed. The step is recorded with its type, its selector and what you entered. If the recording has a trace and position numbers for the step, the trace holds the page before and after it.
- **Whether the page changed by itself could not be worked out.** The recording lists no such change at the time the warning gives.
- **A step is not recorded.** Its page could not be read. This can happen to typing, a dropdown choice, an upload or an assertion. A click or a key press can be left out too, when the recording ends before it could be recorded and the Recorder stops waiting for it.
- **Inputs on a page are not recorded.** The page replaced `JSON.stringify`, or changed how it writes an object, as Prototype.js 1.6 does for arrays, and Playwright reports every input through it. The warning names the page or frame, and comes with the first input the Recorder leaves to it. Your clicks and keys still reach it, but those given while its calls are lost are not recorded. The toolbar may not answer on that page: stop and finish in the Recorder window, at the address the Recorder printed.
- **A step, or something else, is missing from the recording.** The Recorder itself failed to keep it. The warning names the step when a step is missing, and ends with the Recorder's own error. The trace still holds what happened on the page.
- **A step is in the recording without its element, or only as Playwright reported it.** The Recorder could not read Playwright's report of the step in full. Without its element, the step has its type, what Playwright said of the input, such as a click's button, and the page's changes. As Playwright reported it, the step names the element Playwright named, which can be one inside the element it acted on, and an upload is typing of the path the browser shows for it, `C:\fakepath\` and the first file's name. The warning ends with the Recorder's own error.
- **Typing may be missing its latest keys.** The Recorder could not read Playwright's revision of the typing. The trace still holds the keys.
- **An upload is recorded with its first file name only.** The file input was gone, or held other files than Playwright reported, by the time the Recorder read it.
- **Some or all of the trace's snapshots could not be numbered.** The recording has its trace, but lacks the position numbers that open those steps' snapshots.
- **The storage state could not be saved.** `--save-storage` could not write its file, the browser was quit or did not answer within half a minute, or the Recorder broke down while saving. The recording ends as it would have without the save.

If the Recorder cannot start, it prints the reason in one sentence and exits with code 1. It does not start when:

- no Playwright is installed, it is too old, or that version has no Playwright recorder,
- Chromium could not be opened or reached; when Chromium could not be opened, it also names `npx playwright install chromium`, which installs it,
- the `--cdp` address is not on this machine, or the running browser has no page or more than one,
- the `--load-storage` file cannot be read or holds no storage state,
- the Recorder could not be served.

## Limits

- **The trace keeps running while paused.** It runs from the first **Record** after the last **Clear** to **Finish**, so what is on the page while paused, including what you type, can show in it. A request the page sent before **Clear** that ends after the next **Record** can show in it too, with what it sent. Do not type a secret while paused and expect it to be left out.
- **Closing the page right after your last click can lose that click.** End with **Finish** instead, which saves your last step. After such a close, the Recorder can also take about five seconds to end.
- **A double click can, rarely, reach the page as a single click.** The Recorder sends your first click on to the page once you have released your second press, or after a second if you still hold it: the click then ends your press. A second press that lands in the few milliseconds while the first click is being sent is cut short by it, or taken for it. A busy machine makes this more likely.
- **Pasted text, and text from an input method that composes it, may not reach the page exactly as you gave it.** This affects the first thing you type after **Record**, and what you type while an earlier step is still being recorded. The Recorder holds those keys back for a moment and sends them again.
- **In a form that moves the focus by itself, a change can be listed under the step before.** In a verification code with one box per character, for example, typing into the next box before the page is quiet can list that change under the box before. The same can happen when you type right after a dropdown choice or an upload.
- **A press your app acts on with no click on the pressed element after it is recorded only when the page changed or went to another page, or when the Recorder has no read of the page from before the press.** Some autocompletes, selects and menus pick on the press, and some buttons leave the page on it. The browser then fires no click, or, when you let go on another element, gives the click to an element around both. The Recorder records the press as **Pressed**, a click with no Playwright locator: its element is named by its role and name, or by an element around it when two elements on the page share both. A press that changed only the focus, or nothing, is not recorded, unless the page could not be read after it: then it is recorded, with the warning that says so. It is also recorded when the page goes to another page right after it, even when the press did not make it go. What a press is measured from is the page's last read, when that read ended before you pressed. A press made while the page was being read for the step before it, right after typing, or before a page that just opened has finished loading and been read, which can take a few seconds on a slow page, is recorded with no changes listed, even if it changed nothing. What it changed is then listed under the step before or as a change the page made by itself, or, on a page that just opened, is part of how the page first looks in the recording. A drag that changes the page and ends away from where it started can be recorded as **Pressed** too, but not one that only reorders what is on the page, such as moving an item within its list: the Recorder lists no change of order. So text you select from one paragraph into the next, or a button you press and let go away from, is no step when the Recorder read the page before the press and nothing changed; when the page did change, the step names the element you pressed, not the one around both that got the click.
- **A press on an element the page just added can be recorded on a look-alike.** A **Pressed** step names the element from the page's last read. If the page then adds an element with the same role and name as one already there, in the same place, such as a second **Delete** button in the same row, a press on the new one is recorded on the old one.
- **A press made after Assert visibility, while the step before is still being recorded, is not recorded if you let go only once you can pick an element.** The Recorder hands the page to picking then, and it only notes the release.
- **A press made after Stop, while the last step is still being recorded, can be left out or recorded twice.** If you let go of the button only once that step is recorded, a press your app acted on with no click after it is left out, and a click that leads to another page is recorded twice: as the click, and as **Pressed**.
- **A press that opens a list or a menu under the pointer can be recorded without what it opened.** Some selects and menus open on the press, and the list comes up under the pointer. The Recorder cannot hold that click back without closing the list, so it lets it through, unless it still holds back a key or a click you gave before: then that click never reaches the page, as the next limit says. As the first step on a page, right after typing, or when you press while the page is being read for the step before, it starts from a read taken after the press: what opened is then part of the page before the step, or listed under the step before, and a change of focus can be listed under the wrong one of the two steps. If such a first step leads to another page, it can be listed on that page.
- **A press made while the Recorder still holds back a key or a click you gave before reaches the page first.** The Recorder holds back clicks and keys, not presses, so that selecting text and dragging work as they do without it. A menu that opens on the press can then open before the key you typed reaches the page. If you let go on another element, the browser gives the click to an element around both, and that click never reaches the page: a page that acts on that click, rather than on the press, does nothing.
- **Letting go on another element right after Stop can record a click on an element around both.** While the Recorder finishes recording the last steps after **Stop**, it no longer tells such a press apart: it records the click the browser gave to the element around the one you pressed and the one you let go on, not a **Pressed** step.
- **The toolbar on the page cannot be pressed while a `<dialog>` is open as a modal.** The dialog makes the rest of the page inert, the toolbar included, and a press there can close the dialog. Pressing **Assert visibility** on the toolbar also closes a `popover="auto"` that is inside a shadow root, and, on a browser the Recorder attached to, a nested popover that was already open when it attached and comes earlier in the page than the popover it opened from. Press **Assert visibility** in the Recorder instead: the dialog or popover stays open, and you can pick an element inside it. A popover in the page's own document stays open, and dialogs, popovers and menus that a UI library draws from ordinary elements are not affected.
- **Cross-origin iframes and transformed iframes were not tested.** Same-origin iframes and open shadow roots are.
- **Very large pages make the Recorder lag.** It reads the page at each click, at the first key you type after **Record** or on a new page, and once on each page as it has finished loading. That takes 10 to 40 ms on an ordinary page, and up to about two thirds of a second on a page with tens of thousands of elements, such as the Wikipedia article "United States". The Recorder lags with it.
- **A click or key waits up to three quarters of a second for each read it needs.** It needs its own, and also, while the read after the click before it is still under way, that one, and any read queued ahead of it. This is how long the Recorder waits for each read, not when the page gets the click: a read holds the page's own work while it runs. Then the click reaches the page. Its step starts from the page's last read when nothing happened on the page since, and has no warning: a change the page made by itself just before the click is listed with the click, and an element that appeared since that read is named by its selector only. Otherwise the step has no list of changes, and a warning says the page could not be read before it. After a read that ran out, keys you type reach the page without waiting, as they do on any page once it has been read. A read after a step may take five seconds; past that, the step has no list of changes either, and a warning says the page could not be read after it.
- **A page the Recorder can never read is recorded without changes.** A page with 60 or more nested elements that each have a role and a name is one. The Recorder waits three quarters of a second for each read of it before it sends a click on: one wait for the click's own read, and one more while the read after the click before it is still under way. On such a page nothing holds its own work, so the click reaches it soon after. Every click is recorded with the warning that the page could not be read before or after it. Typing is recorded the same way, even the first thing you type there, since the read its first key waits for gives it a start once that read runs out. A dropdown choice or an upload made after a click is recorded the same way too; one made before anything else on the page is left out, with a warning that it is not recorded, once its reads fail.

## Compared with Playwright MCP

A coding agent wrote Playwright page objects and a passing test for the same flow in two ways:

- **ayme capture:** the flow was recorded once, and the agent worked from the recording with the Recorder's skill. The recording was made by a script that gave the steps as input events, not by a person.
- **Playwright MCP:** the agent got the flow as written steps and explored the pages itself.

|                | Time to a passing test | Mean | Runs with a failed test run | Cost                  |
| -------------- | ---------------------- | ---- | --------------------------- | --------------------- |
| ayme capture   | 47 s (44 – 56)         | 49 s | 0 of 5                      | $0.39 ($0.35 – $0.43) |
| Playwright MCP | 91 s (52 – 147)        | 91 s | 2 of 5                      | $0.41 ($0.33 – $0.46) |

Time and cost show the median of five runs, with the lowest and highest in parentheses. Every run ended with a passing test. The time ranges overlap by one run.

A failed test run is a run of the test that failed before its first pass; a command that started no test does not count. In one Recorder run, the test failed twice after that first pass, on a locator that matched two links, and the agent fixed it before the run ended. When each of the ten tests was run three more times afterwards, all ten passed 3 of 3.

The flow has nine steps on a GitHub repository page: through its pull requests, its releases and the Code menu.

**How it was measured**

- **When and where:** once, on 2026-11-23, on a Mac against live github.com. The runs went one at a time, the two sides alternating.
- **Agent:** Claude Code on Sonnet 5.5 (`claude-sonnet-5-5`) at medium effort.
- **Recorder:** `@ayme-dev/cli` built from commit [`acaa6d1f3`](https://github.com/ayme-labs/ayme/commit/acaa6d1f39d51686ca9269f9fd5b788b3ec5e400), with the `ayme-recorder` skill of the same commit, since renamed `ayme-capture`.
- **Time:** the agent's working time from the prompt to the first passing run of the test it wrote, without the wait for the one reply each run got to its plan.

The [measurement's write-up](https://github.com/ayme-labs/ayme/issues/1358#issuecomment-7098192006) has each run and the full method.
