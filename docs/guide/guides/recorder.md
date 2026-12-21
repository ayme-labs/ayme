# ayme capture

How to record a flow in your app with ayme capture and hand the recording to your coding agent.

ayme capture is the `ayme capture` command of the npm package `@ayme-dev/cli`, and the Recorder it starts. You click through a flow in your app, and it saves each step and what that step changed on the page. Your coding agent then turns the recording into Playwright page objects and a test, with the [`ayme-capture` skill](coding-agent-skill.md#ayme-capture).

For a first recording, follow [Hand a flow to your coding agent](#hand-a-flow-to-your-coding-agent), then [Record a flow](#record-a-flow).

The commands are written `npx ayme`, for a project that has `@ayme-dev/cli` in its `package.json`. Without it, run `npx @ayme-dev/cli` in its place.

## Before you start

- Run every command in your project's folder. The Recorder uses that project's Playwright and saves recordings there.
- The project needs `@playwright/test` installed: the Recorder runs on it, and the test your agent writes runs with it. The Recorder needs Playwright 1.62 or newer, and is verified on 1.62 to 1.66. On a newer version it records all the same, and says so once, as [Problems in a recording](#problems-in-a-recording) describes.
- Install Chromium once with Playwright's own `npx playwright install chromium`. The Recorder records in Chromium only.

## Hand a flow to your coding agent

With the `ayme-capture` skill installed, ask your agent to record a flow and say where it starts:

> Record the checkout flow from http://localhost:3000 and write a Playwright test for it.

The agent starts the Recorder at that address. Press **Record**, click through the flow, and press **Finish**. The agent reads the recording, proposes page objects and a test, and writes them once you agree.

You can also record first and hand the recording over afterwards. Run `ayme capture` yourself, then ask the agent to turn the recording into a test, and give it the path the terminal printed as `Recording package:`. Do not point it at `ayme/recordings/latest.yaml` instead: that file is a copy of the latest recording that was saved, so after a run that recorded nothing it still holds the one before.

### In your Agent App's chat: `ayme mcp`

Experimental: what the agent is told and the message the Recorder sends may change in any release.

An Agent App that shows MCP Apps, such as Cursor, Claude Desktop or T3 Code, shows the Recorder in its chat. Register `ayme mcp` as [ayme inspect's guide](inspector.md#in-your-agent-apps-chat-ayme-mcp) shows, then ask the agent to let you record, with the address to start from:

> Let me record the checkout flow from http://localhost:3000.

- The Recorder records the browser of the folder's [Session](connect-an-agent.md#sessions), as [`ayme capture --cdp`](#ayme-capture---cdpurl) records a browser: one `ayme open` opened, or one of your own that `ayme attach` joined. With no Session open, the agent opens one at that address, in a browser you see, which stays open after the recording until `ayme close`.
- A Session on a headless browser is refused, since you see no browser to record in: one opened with `ayme open` and no `--headed`, or attached to a Chromium started headless. The agent is told how to end that Session.
- A Session's browser is recorded by one recording at a time. A second chat, or a second Agent App, in the same project folder starts no second one: its agent is told which recording runs, and the address of that one's Recorder.
- Press **Record**, click through the flow in that browser, and press **Finish**. The Recorder then sends the chat a message with the Recording Package's path, as if you had typed it, and the agent takes it from there. The Agent App may ask you first to allow that message, as T3 Code does.
- If no message reaches the chat, because you declined it or the chat no longer shows the Recorder, tell the agent you finished: it asks `ayme mcp` how its recording ended.
- Each time the agent starts a recording, the chat gets a Recorder of that recording alone. Scrolled back to or drawn again later, it says how its recording ended, and never shows a later one.
- The recording is the Session's, not `ayme mcp`'s. It goes on when the Agent App stops `ayme mcp`, as T3 Code does after each turn of the agent, and the Recorder in the chat keeps working.
- The recording ends with its Session: `ayme close` and `ayme detach` save it first and print the Recording Package's path, and so does closing the browser. If the Session's process is killed, the recording is lost, and the agent is told so when it asks.
- A Session that was open while you upgraded ayme cannot start a recording. The agent is told to close it; the next Session records.
- With a Session open, the address you give is not used: the Recorder records the page that Session shows.
- The page the Agent App shows holds the key to that recording's Recorder, so whoever can read that page can use the Recorder until the recording ends.
- In an Agent App that does not show MCP Apps the recording still starts, and the agent is given the Recorder's own address to pass on: open it in any browser to control the recording. `ayme capture` does the same without an agent.

## Commands

`npx ayme --help` lists every command and flag.

### `ayme capture <url>`

Opens `<url>` in Chromium, with the Recorder beside it and a small toolbar on the page. Recording is off at first, so you can log in or get to your starting point. Press **Record** to start.

```sh
npx ayme capture http://localhost:3000
```

The terminal prints the Recorder's address, such as `Recorder UI: http://127.0.0.1:52011/`, and, once the recording is saved, `Recording package: <path>`.

- `--headless`: runs Chromium without a window. Open the printed `Recorder UI` address in a browser to control the recording.
- `--start-recording`: starts recording before the page loads, so the recording and its trace include the first page load. The page opens blank and then goes to `<url>`. Wait for it to open before you do anything: what you do on the blank page is not recorded.
- `--load-storage <file>`: opens the page with the cookies and local storage from `<file>`, a Playwright storage state file. [Record a logged-in app](#record-a-logged-in-app) says where to get one.
- `--save-storage <file>`: when the recording ends, saves the browser's cookies and local storage to `<file>`, even if nothing was recorded. It cannot save if you quit the whole browser.

### `ayme capture --cdp=<url>`

Records a Chromium that is already running, such as one you prepared by hand or one a script drives. Start that browser on this machine, with its DevTools protocol open, for example with `--remote-debugging-port=9222`, and with exactly one page open. Then pass its address:

```sh
npx ayme capture --cdp=http://127.0.0.1:9222
```

- The Recorder records that page where it is, without navigating it.
- The Recorder does not open by itself. Open the printed `Recorder UI` address in any browser.
- What a script does in that browser is recorded like your own clicks and typing.
- When the recording ends, the browser stays open.

## Record a flow

The Recorder window has every control, and lists what you record as you go. The toolbar on the page has two of its controls: the button that records, stops and continues, and **Assert visibility**. Both always show the same state, so use whichever is closer.

![The Recorder window during a recording, with numbered controls, a page heading, steps with their changes, a change without a step, and a discarded step](../images/recorder-window.png)

1. **Record** starts recording. Wait until the button reads **Stop** before your first step: what you do before that is not recorded. **Stop** pauses: while paused you can use the page freely, and nothing you do is recorded, nor anything the page changes. Wait until the button reads **Continue recording**, which resumes the same recording.
2. **Assert visibility** records that an element must be visible. Press it, then click the element. An outline shows which element a click would pick, and the click does not reach your app. Press the button again to leave without picking.
3. **Clear** throws away the steps recorded so far, so you can start over.
4. **Theme** switches the window between your system's theme, light and dark.
5. **Finish** saves the recording, including your last step. You do not need to press **Stop** first.
6. **Pages.** A heading starts each page you visit: when you press **Record**, when a new tab or window opens, and when a page goes to another site or another path. A reload, or a change of only the address's query or hash, stays under the same heading.
7. **Steps.** Each click, typed text, key press, dropdown choice and upload, with the element it acted on. A step named **Pressed** is a press your app acted on with no click after it, as when a menu opens on the press and you let go on one of its items.
8. **Changes.** Under each step, the elements it made appear, removed or changed, with the old and new value of a changed one. They can show a moment after the step.
9. **Changes without a step**: something that changed without you doing anything, such as a banner that loaded late. Its title says how many elements appeared or were removed, such as **Element appeared**, or reads **UI Changed** for any other change.
10. **A discarded step**, struck through, with **Restore**, which brings it back.

A marked row between the steps that reads **Something you did here may not be recorded** is a Recording Gap: the Recorder gave up on something you did there, such as a click it was still waiting to hear of when you pressed **Stop** or **Finish**, or it lost something it cannot place, such as a report of Playwright's it could not read, and the row comes after the last step it had then. If it matters, do it again: it is recorded where you do it. Your agent finds the gap in the recording, with what it was when the Recorder knows. You can discard the row once you have done the action again or when it does not matter, as [Leave steps out](#leave-steps-out) describes.

After **Stop**, **Clear** or **Finish**, the Recorder may need a moment to finish the step in progress. Until it has, the window shows a status that starts with **Wrapping up**, and the buttons wait.

Elements are named by their role and name, such as `button "Add project"`. Many elements of one role that appear or go at once, such as the items of a list, share one row: expand it to see each of them. Hover an element in the window to highlight it on the page. Hovering the element of a step also shows its Playwright locator, such as `getByRole('button', { name: 'Add project' })`.

### Leave steps out

To leave a step out of the recording, hover it and press **Discard**, at any time between **Record** and **Finish**. A change without a step can be discarded the same way, and so can a Recording Gap's row. A discarded row shows struck through, with **Restore**, which brings it back.

To do again something a Recording Gap missed: press **Stop**, put the page back as it was, press **Continue recording**, do it again, and discard the row. Your agent sees the row was discarded.

- Discarding does not undo anything on the page. What you do next is recorded from the page as it is.
- Discarding does not remove the step from the trace, so it does not hide something you typed by mistake.
- **Clear** drops your discards with everything else.

## End a recording

Each of these ends the Recorder and saves what was recorded:

- press **Finish**,
- close the last recorded page,
- press Ctrl+C in the terminal,
- close the terminal, or lose the SSH session it runs in.

End with **Finish** when you can: closing the page right after your last click can lose that click.

After Ctrl+C the terminal prints `Saving…`. Wait for `Recording package:`, or for `Recording was empty` when nothing was recorded.

The lines after it say what the recording lacks, and each is there only when it applies:

```text
Recording package: ayme/recordings/rec_…/package.yaml
7 steps: 1 recorded with less, 1 may be missing something.
Not saved: the storage state, auth.json. EACCES: permission denied.
The trace is saved, without the call ids that open each step in it.
```

- **Recorded with less** counts the steps whose changes, element or text the Recorder could not read in full. **May be missing something** counts the places, marked in the Recorder window's timeline, where something you did may not be recorded and that you did not discard. Your agent reads both from the recording.
- **Not saved: the storage state** says that `--save-storage` did not write its file, and why, so the login is not saved. Save it again.
- **The trace is saved, without the call ids** says your agent cannot open each step's snapshots in the trace by its own call ids.

`ayme capture` exits with 0 when everything asked for was saved, 1 when it saved no package because the Recorder failed, and otherwise 2 when the storage state `--save-storage` asked for is not saved, whether a package was saved or the recording was empty. It also exits with 1 after an error the Recorder did not expect, which it prints, even when it then saved the package and printed its `Recording package:` line. A trace without its call ids still exits with 0.

Do not end by quitting the whole browser. The Recorder ends then too, but the recording can be saved without its trace, and `--save-storage` cannot save.

## Record a logged-in app

The Recorder does not keep you logged in between recordings. Unless you use the storage flags, each `ayme capture <url>` opens a browser with no cookies and no local storage. To record an app that needs a login, do one of these:

- **Log in before you press Record.** Recording is off at first, so the login is not recorded.
- **Load a saved login** with `--load-storage <file>`. To save one, run `ayme capture` with `--save-storage <file>`, log in, then close the page or press Ctrl+C. The file holds your login, so keep it out of git. A file from `npx playwright codegen --save-storage <file>` or from your project's own login setup (`context.storageState()`) works too.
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

`package.yaml` is the file your agent reads.

The first save creates `ayme/.gitignore`, which lists `recordings/` and itself, or adds a `recordings/` line to the one already there. A recording holds what you typed and the cookies the site set, so commit one only when it was made without a login. To commit recordings, put `!recordings/` in that file instead: a save leaves the file alone when a line there already names the folder. A save that cannot write to the file, such as a read-only one, saves the recording without the line and says nothing, so check the file before you commit.

### Trace

The trace is a standard Playwright trace, with DOM snapshots and network requests and no screenshots. Open it with your project's own Playwright:

```sh
npx playwright trace open ayme/recordings/rec_20261113T195055354Z/trace.zip
```

## Problems in a recording

The Recorder says what it may have missed where you look: in the Recorder window while you record, and in the terminal when the recording ends. Between its first lines and its closing lines the terminal prints nothing.

When your project's Playwright is newer than ayme supports, the Recorder window says so above the first page, from before you record and after **Clear**: **Playwright 1.99.0 is newer than ayme supports (up to 1.66).** Recording works, but a step may be missed or misread. The terminal prints the same as the first line when `ayme capture` starts, and your agent reads it from the recording. To record without it, install a supported Playwright.

A step whose changes the Recorder could not read says so in the Recorder window, in place of its changes: **What changed after this step is missing.** If the step matters, discard it and do it again while you are on the page. Your agent reads the same from the recording.

A step, or a change the page made by itself, whose changes the Recorder window cannot list says so in place of them: **These changes cannot be shown here. The Recording Package has them.** Nothing is missing, so there is nothing to do.

Where the Recorder could not read the page between your steps, or where a page starts, the Recorder window shows nothing: what the page did there by itself is for your agent, which reads it from the recording.

A step the Recorder read only in part, such as an upload whose file names it could not all read, shows in the Recorder window as any other step. Your agent reads from the recording what is missing, and asks you when it needs it.

Where something you did may not be recorded, the timeline has a marked row of its own, a Recording Gap, as [Record a flow](#record-a-flow) describes.

A page whose inputs may not be recorded says so in the Recorder window, under its heading: **What you do on this page may not be recorded. Tell your agent what you did here.** The page replaced `JSON.stringify`, or changed how it writes an object, as Prototype.js 1.6 does for arrays, and Playwright reports every input through it. Part of what you do on that page can be missing from the recording, and the toolbar may not answer there: stop and finish in the Recorder window. Your agent reads the same from the recording, and asks you what you did there.

When the recording ends, the terminal's closing lines count the steps recorded with less and the Recording Gaps you did not discard, and say what the save left out, the storage state or the trace's call ids ([End a recording](#end-a-recording)). Your agent reads the steps recorded with less and the Recording Gaps from the recording itself.

## Limits

- **The trace keeps running while paused.** It runs from the first **Record** after the last **Clear** to **Finish**, so what is on the page while paused, including what you type, can show in it. A request the page sent before **Clear** that ends after the next **Record** can show in it too, with what it sent. Do not type a secret while paused and expect it to be left out.
- **Pasted text, and text from an input method that composes it, may not reach the page exactly as you gave it,** when it is the first thing you type after **Record**, or while an earlier step is still being recorded.
- **The toolbar on the page cannot be pressed while a `<dialog>` is open as a modal, and its Assert visibility closes a `popover="auto"` inside a shadow root.** The dialog makes the rest of the page inert, the toolbar included. Press **Assert visibility** in the Recorder instead: the dialog or popover stays open, and you can pick an element inside it.
- **Answer a dialog the page opens before you press Stop or Finish, or close the page.** The step that opened the `alert`, `confirm`, `prompt` or "Leave page?" dialog records the first one it opened with your answer and what that answer did. A step whose dialog is still open then is saved at once, with its dialog marked as not answered and without what it changed. With `--cdp`, a dialog still open when the recording ends is closed as with Cancel. A script that drives the page answers its dialogs itself, with Playwright's `page.on("dialog")`, or Playwright dismisses them.
- **Cross-origin iframes and transformed iframes were not tested.** Same-origin iframes and open shadow roots are.
- **Very large pages make the Recorder lag.** It reads the page at each click, at the first key you type after **Record** or on a new page, and once on each page as it finishes loading. A page with tens of thousands of elements takes longer to read.
- **A page the Recorder cannot read is recorded without changes,** such as one with 60 or more nested elements that each have a role and a name. Each step on it says in the Recorder window that what changed after it is missing. An assertion, typing, a dropdown choice or an upload there can also be left out, with a Recording Gap's row in its place.
