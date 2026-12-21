# Recorder fixture

The end-to-end tests of the Recorder and the fixture pages they record. It is
private and never published.

```
app/         the fixture pages
ayme/        the fixture pages' Page Objects, defined with ayme
tests/       the shared fixtures (fixtures.ts) and one spec per concern
```

The pages ship no ayme, so their Page Objects live where ayme's guide for
that case puts them, [Connect an agent](../../docs/guide/guides/connect-an-agent.md#set-up-your-project):
one class per page in `ayme/pom/`, exported from `ayme/page-objects.ts`.
A spec reaches the pages only through them: a Page Object supplies the
locator and `person` acts on it with real input, and what the spec reads of
a page, the Page Object reads.

This folder is also the project the recorder runs in: it has Playwright
installed, and the tests start the built `ayme` command of `@ayme-dev/cli`
here as a child process, `ayme capture`, as a developer would in their own
project. The recorder loads this project's Playwright; the command brings
none of its own.

Each test serves the fixture pages on a free port (`fixturePages`), so it can
see which requests the recorder's browser made. Add a spec file for a new
concern and reuse `fixtures.ts`. A spec whose every test plays the recorded
browser by hand through `startScriptedRecorder` is named `*.scripted.spec.ts`,
after its [Lane](../../docs/testing.md#test-lanes); a spec with a test that
records a real browser is not.

- `capture.spec.ts` runs the command with `runRecorder`. Assertions go through
  what the command prints, its exit code and those requests, and through the
  browser's own list of its pages over `run.debugEndpoint`, which shows the
  recorder window opened in a context of its own.
- `recording.spec.ts` records. These tests press Record and Finish through
  the engine's handle, not the window: they start the engine in the
  test's own process with `startRecording` and press both through its handle.
  The project is a folder of the test's own inside this app, which is where
  the package is saved. Input is a person's: `person` sends raw input events
  over the test's own connection to the browser, so it is no call of the
  Playwright that records. Assertions read the Recording Package from disk.
  `tests/expected/` holds expected package text; `cart.package.txt` is what
  the throwaway prototype of pull request #1268 wrote for the same clicks,
  with what differs from run to run replaced, and the focus each click's
  press moved written with that click, as decided on 18 November 2026,
  rather than as a change of its own before it.

- `attach.spec.ts` records a running browser: `runningBrowser` launches one
  with its page open before the recorder comes, and its connection is another
  automation client in that browser. `recordedBrowser: "attach"` has
  `startRecording` attach to such a browser instead of launching one.
  Two of its tests run the command, `ayme capture --cdp=<url>`, with
  `runRecorder`: one shows it does not navigate the page and leaves the
  browser open and usable, the other records the page through the recorder
  window and reads the package the command saved. The third records through
  the engine's handle, with clicks the other automation client gives.

- `controls.spec.ts` stops, continues, clears and finishes a recording, the
  same way: through the engine's handle, with a person's input, reading the
  package from disk.

- `trace.spec.ts` opens a recording's trace with the stock `playwright trace`
  of the project's own Playwright (`stockTrace.ts`), as a reader does: by the
  call ids the package gives. `stockTrace.ts` names the flag that picks
  a snapshot's phase by the installed version: `--name` on Playwright 1.62,
  `--phase` from 1.63.

- `inputs.spec.ts` records every kind of input on `app/inputs.html` the same
  way: typing, on a small page (`?small`) and a big one on keyboards of several
  languages too, key presses, a native select, a file upload, a double click,
  and clicks inside a frame, an open shadow root and on an element the page
  structure does not list.

- `liveFills.spec.ts` checks typing as it shows in the window while it is
  typed and as it is saved, on `app/large.html`, a page large enough that a
  read of it takes a while: a fill shows before the page is read again,
  follows every key, keeps its place, and the next action makes it final;
  Stop keeps its text and Clear removes it. It also holds the paths of the
  lifecycle model's bugs 6 and 7.

- `targets.spec.ts` checks the element a step names on `app/nested.html`:
  a click, and a double click, on the text inside a link or a button names
  the link or the button, as Playwright's selector does, whether the page
  structure lists the element clicked or not.

- `toolbar.spec.ts` drives the in-page toolbar through its page object
  (`@ayme-dev/recorder-window/testing`), with a person's input, in pages a
  real recorder records, beside the window when `startRecording` is asked to
  serve it. Every recording `startRecording` starts has the toolbar, as the
  CLI gives it.

- `toolbar.scripted.spec.ts` drives the toolbar on the engine's scripted
  browser, to hold a wrap-up for as long as the test likes.

- `window.scripted.spec.ts` drives the recorder window through its page objects
  (`@ayme-dev/recorder-window/testing`), served by the real server of a
  recorder on the engine's scripted browser (`@ayme-dev/recorder/testing`):
  the test plays the browser by hand, and opens the window's address in its
  own page.

- `pressActs.spec.ts` records presses `app/press-acts.html` acts on with no
  click after them, on a launched and an attached browser, and the presses
  that are no step: a drag that changes nothing, text selected across two
  paragraphs.

- `pageFunctions.spec.ts` records `app/cart.html` while the page hands the
  recorder's target watch a note of nothing on each click: each click is
  still a step of the package.

- `assert.spec.ts` uses Assert visibility from the toolbar and the window,
  also on a page that loads while it is on (`departing.html`, which goes on
  to `arrival.html` by itself), and hovers entries' targets and the rows of what they changed in the
  window, in pages a real recorder records, including a step whose click
  led to another page (`catalog.html`, to `basket.html` with one match and
  to `wishlist.html` with two): the highlight is read off the recorded page.

- `outsideClick.spec.ts` presses Assert visibility on the toolbar with a
  panel open on `app/outside-click.html`, which closes it on a press outside
  in one of five ways: a click on the document, a pointerdown or a mousedown
  on it in the capture phase, the focus leaving it, and the browser's own
  light dismiss of a `popover="auto"`. The panel stays open and what is
  inside it is asserted.

- `dialogs.spec.ts` clicks Delete on `app/list.html`, whose confirm the
  person answers over the test's own connection, as no Page Object can reach
  a native dialog. Its first test has the person answer OK: the recorder
  leaves every dialog to the person, and the recording holds the answer and
  what it did. Its second presses Finish while the confirm is open: the
  package is saved at once, with the click and its dialog unanswered.

- `pageBreaksReports.spec.ts` records on `app/legacy.html`, which writes
  arrays as Prototype.js 1.6 does and so breaks every report Playwright
  sends from it, through the recorder window: the page's banner, under its
  heading, and its Visit in the package read from disk.

- `review.spec.ts` discards and restores entries while recording and while paused, through the
  engine's handle on real Chromium, and reads the package from disk.
  `windowReview.scripted.spec.ts` does it in the recorder window, through its page
  objects, on the scripted browser.

- `recordingGap.scripted.spec.ts` leaves out a click whose report never comes, on the
  engine's scripted browser as `window.scripted.spec.ts` does, and reads its
  Recording Gap in the window and in the package saved to disk.

- `storage.spec.ts` runs the command with `--load-storage` and
  `--save-storage` on `app/login.html`, a stand-in for a login whose "Log
  in" sets a cookie and a local storage entry, never a real login. It reads
  the storage state file the command saved, opens it with the test's own
  Playwright, and gives the command one Playwright saved. The login page
  links to the cart on another origin of the same server (`localhost` for
  `127.0.0.1`), so that the save reads the login page's local storage from a
  page Playwright opens for it, which leaves nothing in the package or the
  trace.

Two environment variables exist for these tests, and `runRecorder` sets both:

- `AYME_RECORDER_HEADLESS=1` launches the browser without a window, since the
  tests run where there is no screen.
- `AYME_RECORDER_DEBUG_PORT=<port>` also opens the browser's DevTools protocol
  on that local port, so a test can act in the recorded browser over a
  connection of its own, as the person would: `run.closePage(url)` closes a
  page through it.

The Playwright project `attach` runs the first test of `recording.spec.ts`,
the call-id test of `trace.spec.ts` and the first test of `dialogs.spec.ts` again on a running browser
the recorder attaches to; the project `launch` runs every test.

`recording.spec.ts` runs on another Playwright version when
`AYME_RECORDER_PLAYWRIGHT_PROJECT` names a project folder with that version
installed: each test's project is then a folder inside that one, so the
recorder finds that Playwright. CI runs the first test of that file this way
once per supported version, in both projects; the range is in
[`packages/browser/playwright-range.json`](../../packages/browser/playwright-range.json).

## Running

Run from this directory inside the repository's Devbox shell. `pnpm test:e2e`
tests the built packages, so build first; Turbo's `test:e2e` task does.
