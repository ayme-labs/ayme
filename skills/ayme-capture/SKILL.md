---
name: ayme-capture
description: Record a user flow with ayme capture while the user drives their app, then turn the Recording Package into Playwright page objects and a test, or a parameterised automation of the flow.
---

# ayme capture

ayme capture listens while the user drives their app in a browser, and
writes what it saw to a Recording Package: the page structure at each visit,
what changed and every interaction.

Read `ayme/CONVENTIONS.md` first, when it exists. It holds what the user
settled for ayme and its skills in this repository, and it overrides this
skill's defaults. Read its opening part, which holds for every skill, and its
`Recorder` section, and follow any line that points to another file.

1. **Choose the command.** When the project's `package.json` has no
   `@ayme-dev/cli`, the command is `npx @ayme-dev/cli@latest`, the newest
   release. When it has one, the project pins its version, and the command is
   `npx @ayme-dev/cli`, which runs the pinned copy. Check that copy first with
   `npm ls @ayme-dev/cli`:
   - When that fails, lists no version or marks the version `invalid`, the
     pinned copy is not installed, and `npx @ayme-dev/cli` would run another
     version. Ask the user to install the project's dependencies, and wait.
   - When it lists a version before 0.4, that is the old Recorder,
     `ayme-recorder`, which has no `capture`. Ask the user to upgrade, as
     [Upgrade](https://github.com/ayme-labs/ayme/blob/main/docs/guide/upgrade.md)
     describes, and wait.

   Below, `<ayme>` stands for the command you chose.

2. **Record.** In the project's folder, run `<ayme> capture <url>`, with the
   URL where the user wants to start, somewhere it can keep running. It opens
   the page in Chromium, with the Recorder window beside it and a small
   toolbar on the page. Recording is off until the user presses Record; they
   perform the flow and press Finish. The command then prints
   `Recording package: <path>`, and `ayme/recordings/latest.yaml` is a copy
   of the newest package.
   - Its exit code says what was saved, as
     [End a recording](https://github.com/ayme-labs/ayme/blob/main/docs/guide/guides/recorder.md#end-a-recording)
     lists. On 1, tell the user why from the line it printed. It may
     print that line, close the recorded pages, and exit only once the user
     closes the Recorder window, so tell them as soon as you see it. On 2,
     tell the user the login is not saved, as its `Not saved:` line says, and
     do not go on as if it were.
   - The lines after the package's path count its steps recorded with less
     and its Recording Gaps, and say when the trace lacks its call ids. Read
     what they count from the package itself, as
     [Incomplete entries](#incomplete-entries) and
     [Recording Gaps](#recording-gaps) describe, not from the lines.
   - The Recorder uses the project's own Playwright and records in its
     Chromium. When the command says Playwright could not open Chromium, run
     `npx playwright install chromium`, then the command again.
   - To record a Chromium the user already has running, run
     `<ayme> capture --cdp=<url>` instead, with the address of its DevTools
     protocol, such as `http://127.0.0.1:9222`.
   - When the user asked for an automation of a flow with new data, add
     `--start-recording`: the Recorder then opens already recording, so the
     package holds the first page load, which the replay test needs. Tell
     the user not to press Clear or Stop during this recording: Clear throws
     the first page load away, and requests made while paused stay in the
     trace, where the replay can take them for the flow's own. To start
     over, the user presses Finish, and you run the command again.
     `--start-recording` does not apply with `--cdp`, so use the browser the
     Recorder opens.

3. **Read** the package, as [Read the package](#read-the-package) describes.
   Leave every discarded entry out of the page objects and the test. A package
   with no kept entry has no flow to implement: tell the user whether it
   captured nothing or every entry is a stub, and stop. First, for each visit
   with `inputsNotRecorded: true`, ask the user what they did on that page,
   as [Read the package](#read-the-package) says: such a page can leave no
   entry.
4. **Follow** the playbook the user's request calls for, and ask when it is
   unclear:
   - [Mirroring test](playbooks/mirroring-test.md): a test that replays the
     flow against the user's app.
   - [Production automation](playbooks/production-automation.md): a
     parameterised automation that does the flow with new data, such as data
     entry that ends in a real submission.

## Read the package

The package is YAML-style text; it may not parse as YAML. Its outline:

```text
recordingId: rec_…
mode: structural
createdAt: 2026-…               # when the recording was stored
url: https://…                  # where the recording started
tracePath: ayme/recordings/rec_…/trace.zip   # relative to where ayme capture ran
playwright:                     # only when the project's Playwright is newer than ayme supports
  version: 1.99.0
  verified: false
visits:                         # one per page: where recording started, a tab that opened, or a navigation to another site or path
  - visitId, url, cause
    inputsNotRecorded: true     # only when the page broke Playwright's reports: see below
    incomplete: [baselineTree]  # only when the baselineTree is missing or may be wrong: see Incomplete entries
    baselineTree:               # the page just before the first `interaction` entry; with none, the last read
    timelineEntries:            # in order
      - kind: interaction       # or `change`, or `gap` (see Recording Gaps)
        timestamp               # see Timestamps below
        discarded: true         # a stub only; absent on a kept entry
        interaction:            # stub: id, type. Kept adds targetRef, values, dialog
        incomplete: [changeTree]   # a kept entry, only when a part is missing or may be wrong
        detail:                 # a kept entry, only with the Recorder's own error: for a bug report
        changeTree:             # a kept entry, only when something changed
traceActionPoints:              # where the trace holds each `interaction` entry
  - interactionId, pageId, beforeSnapshotId, afterSnapshotId, startedAt, endedAt   # either snapshot id can be absent
```

When the header has `playwright`, the project's Playwright was newer than
the versions the Recorder is verified on. It recorded all the same, but any
step may be missing or misread: check each step against the trace, as
[Use the trace](#use-the-trace) describes, before you rely on it.

A visit with `inputsNotRecorded: true` is of a page that broke Playwright's
reports, as a page that replaces `JSON.stringify` does: what the user did
there may be missing from its `timelineEntries`, and its `baselineTree` can
be empty. Ask the user what they did on that page, by its URL, before you
write its steps.

Timestamps are milliseconds on the monotonic clock of the Recorder's Node
process, counted from when that process started; compare them only with each
other. An interaction's `timestamp`, and
its trace point's `startedAt`, is when its input reached the page; for typing,
a select or an upload, which the Recorder does not hold back, it is when the
Recorder read the page just before it. A `kind: change` entry's `timestamp` is
when the Recorder read the page that showed the change. A trace point's
`endedAt` is when the interaction's "after" was read. A step that left the
page before the Recorder read the page again has an `endedAt` but no
`afterSnapshotId`: its "after" is the next visit's. Typing that made the page
navigate after the Recorder had read the page during it keeps that last read
of its own page as its "after", with its `afterSnapshotId` and `endedAt`.
With no "after" at all, `endedAt` equals `startedAt`.

A visit's `cause` is `initial` for the page the recording started on,
`navigate` for a page that went to another address, and `openPage` for a tab
or window that opened. The package does not say what made a page navigate.
When the last step of the visit before could have led there, such as a click
on a link or Enter pressed in a form, check in the trace and on the page
whether it did. When no step could have, the user used the browser's Back or
Forward button or typed an address, or the page redirected by itself. When
the cause is still unclear, ask the user rather than guess. A
reload of the same address starts no visit, and neither does a change of only
the address's query or hash.

A package made by the 0.1 Recorder differs in a few places; see
[Packages from the 0.1 Recorder](#packages-from-the-01-recorder).

Nodes carry no locators. An interaction's `targetSelector` identifies its
target; read any other locator from the trace, as
[Use the trace](#use-the-trace) describes.

A ref, such as `e5`, names a node within this package. Refs link an
interaction to its target and a change to the node it changed. They never go
into code, and the trace does not carry them. Refs are per visit: the same ref
in another visit is another element. Copy refs exactly as they are written.

An element keeps its ref for the whole visit while the page keeps it, also
when its name, text or state changes. When the page re-creates an element in
the same place with the same role and name, the Recorder takes it for the
same element and it keeps its ref too: a button the page re-renders after a
click is still `e5`. An element the page re-creates with another name is a
new element to the Recorder: it gets a new ref, and the old one is
`<removed>`.

A `changeTree` holds only the paths down to what changed. `<added>`,
`<removed>` and `<changed>` mark nodes that appeared, disappeared, or changed
their own content or state; an unmarked node is only the path to a change
below it. After the user adds a second item to the cart, the cart button
re-renders with a new name, the count changes and a button appears:

```text
- [ref=e1]:
  - <added> [ref=e9] button "Cart, 2 items"
  - <removed> [ref=e4] button "Cart, 1 items"
  - <changed> [ref=e3] paragraph: "Items: 2"
  - <added> [ref=e10] button "Remove item"
```

Here the page re-created the cart button, so it shows as a new button and a
removed one. Had the page kept the button and changed only its text, the tree
would show `<changed> [ref=e4] button "Cart, 2 items"` instead.

`<reordered>` marks a node whose child elements changed order, as when the
user sorts a list or drags an item in it. All of them are below it in the new
order. One with no mark is there for its place: what is inside it is listed
only where it changed.

```text
- [ref=e1]:
  - <reordered> [ref=e3] list "Queue":
    - [ref=e5] listitem: Bravo
    - [ref=e6] listitem: Charlie
    - [ref=e4] listitem: Alpha
```

An item whose words are inside it, such as a table row with its cells, shows
only its role and ref, as `- [ref=e12] row`: find that ref in the visit's
baseline tree, or where it was `<added>` since.

The order before is that of the visit's baseline tree with the changes since.
A child that appeared or was removed has its own mark; that alone does not
mark the parent `<reordered>`.

An interaction names its target by `targetRef`, a node in the visit's baseline
tree or one `<added>` earlier in the same visit, or a node a discarded change
added; [Discarded entries](#discarded-entries) says how to read that one.
After a read the Recorder could not keep, which an `incomplete` on that entry
or on an earlier one of the visit says, a `targetRef` can name a node none of
these lists: find the element by `targetSelector` then. Its other fields, such as a fill's `text`, are the values the user entered. A
click's `button` says which mouse button it was: `left`; `right` for a
right-click, which the user made to open a menu; or `middle` for a middle
click, as on a link to open it in a new tab. A middle click on a checkbox or
a radio is a `click` with `button: middle`, not a `check`: it checks nothing.
Its `clickCount` is 2 for a double click.

A `click` with `selectedText: true` is a double click that selected a word
on the page, or a triple click that selected a paragraph. The user may have
meant only that, such as to copy it, so leave the step out of the test,
unless its `changeTree` shows the app acted on it too, as when a double click
opens an editor. A `changeTree` that shows only the focus (`[active]`) moving
is no such sign. Keep the step, too, when its target is a control, such as a
button or a link: quick clicks on one built from a `div` select its words as
well, and what it did may not be in the tree, as when it zooms a canvas. Keep
one with a `dialog`. Keep one, too, when a later step acts on the selected
text, such as a click on a Bold button or a key pressed in an editor. When its
`incomplete` lists `changeTree`, or the page changed right after it, in a
`kind: change` entry or a new visit, or a later step needs what it did, such
as a file it downloaded, check in the trace or ask the user. The package does
not say which text was selected.

A `click` with `pressOnly: true` is a press of the left button that the page
acted on with no click on the pressed element after it: the page picked an
option, removed the pressed element or left on the press itself, so the
browser fired no click, or the person released the button on another
element, as when choosing from a menu that opened on the press, so the
browser gave the click to an element around both.
Its target is the element pressed: the user may have let go on another
element, which the step does not name, and its `changeTree` shows what the
press did. Replay it as a click on its target, which includes the press,
when that click does what its `changeTree` shows, as when a list picks an
option on the press. When it shows more, as when the user pressed a menu's
trigger and let go on one of its items, a click on the trigger only opens
the menu: replay it as a click on the trigger and then on the item its
`changeTree` shows was chosen, or ask the user. It has no
`targetSelector`: find its element by the role and name of its `targetRef`
in the tree. It can name the nearest ancestor that tells the element apart,
when two elements share its role and name, or be `null`. With `targetRef`
`null`, its `pressedElement` names the element by its role and name, such as
`option "Paris"`, when the page gave it a role. The press may have taken the
element away, so look for it in the page as it stood before the press. When
two elements there fit it alike, or it has neither field, read its
`changeTree` and ask the user which element it was. One with no `changeTree`
left the page on the press, and the next visit's baseline shows where it
led; or it was pressed while the page was being read for the step before,
and what it changed is listed under that step or in a `kind: change` entry
after it; or its page could not be read, and its `incomplete` lists its
`changeTree` ([Incomplete entries](#incomplete-entries)). When its `changeTree`
shows something moved, such as a `<reordered>` list, the user dragged it: ask
the user rather than replay it as a click.

```text
interaction:
  id: interaction_3
  type: fill
  targetRef: e11
  targetSelector: '[data-test="username"]'
  text: standard_user
```

A step that made the page open an `alert`, `confirm`, `prompt` or
`beforeunload` dialog carries it as `dialog`: its `type`, its `message`, and
the user's `answer`, `accept` for OK or `dismiss` for Cancel, with the
`promptText` a prompt was accepted with. Its `changeTree` shows what the page
did after that answer. Only the first dialog a step opened is recorded: one
the page opened after it, as the alert a confirmed delete shows, is not in
the package. Playwright dismisses a dialog nothing handles, so register the
handler before the step, with the recorded answer:

```text
interaction:
  id: interaction_4
  type: click
  targetRef: e7
  targetSelector: internal:role=button[name="Delete"i]
  button: left
  dialog:
    type: confirm
    message: Delete Milk?
    answer: accept
```

```ts
page.once("dialog", (dialog) => dialog.accept()); // `dismiss` for Cancel
await page.getByRole("button", { name: "Delete" }).click();
```

With `answer: unanswered`, the dialog was still open when the recording
ended or stopped, or when its page closed, and the step has no `changeTree`:
ask the user which answer the flow needs. A dialog that opened with no step
held back by the Recorder, such as on a timer or after typing, is not in the
package.

`targetRef` and `targetSelector` name the element the user acted on: for a
click on the text or an icon inside a link or a button, the link or the
button. They can name different elements when that element is not in the
tree, such as a decoration with no role: `targetRef` is then its nearest
ancestor the tree lists, while `targetSelector` still names the element
itself. A Recorded Assertion, a `kind: interaction` entry whose `type` is
`assertVisible`, names the element the user picked in the same way: they
marked an element that must be visible, and the click that picked it did not
reach the app. `targetRef` is `null` with
the selector present when a key was pressed while nothing on the page had
focus, as the key then goes to the page's body, which the tree does not list.

A `kind: change` entry is a change the Recorder could not tie to an
interaction. Read it together with the steps around it. It is usually the
late result of an earlier step, such as data that finished loading. The
focus a click's press moved to the clicked element, and away from the one
before, is in that click's own change tree, not a change before it, nor in
the change tree of the step just before it, such as the typing before a
click. A page's first click can lack it, when another element, such as a
field the page focused by itself, had the focus. A change no recorded action explains can also come from a hover, or from
something the page does on its own in between, such as an async update. One
that only shows a `<reordered>` list can be the user's drag: the browser takes
over the press on an element with the `draggable` attribute, so the package
has no step for it. Ask the user. Before the first step, such a drag leaves no
entry at all: the baseline tree already has the new order.

A recording can have pauses: the user pressed Stop, did something, and pressed
Continue. What the page changed during a pause is not in the package at all,
neither as a `kind: change` entry nor in the next step's `changeTree`. After
Continue, changes are counted from the page as it stood then. So after a pause
the baseline plus the Change Trees no longer add up to the page: a node can be
there, or be gone, with no entry saying so. When a step after a pause acts on
an element nothing in the package added, read the page from the trace, at that
step's `beforeSnapshotId`.

## Discarded entries

The user can discard a whole interaction, unassigned change or
[Recording Gap](#recording-gaps). It stays in the timeline, in order, as a
stub:

```text
- kind: interaction
  timestamp: 100
  discarded: true
  interaction:
    id: interaction_1
    type: fill
- kind: change
  timestamp: 150
  discarded: true
- kind: gap
  timestamp: 3340.088
  discarded: true
```

A stub has no target, entered value or `changeTree`, and a gap's stub has no
`missed`. When a kept step depends on one, ask the user how the flow should
reach it. A discarded gap means the user saw it and dismissed it: it did not
matter, or they did the action again, which is then a kept step after it.

A kept `targetRef` can name an element a discarded entry added. The trace
still has the page around a discarded interaction: find its `interactionId`
in `traceActionPoints` and open the call ids it has, as
[Use the trace](#use-the-trace) describes. A discarded `kind: change` has no
entry there: open the `afterSnapshotId` of the interaction before it, or the
`beforeSnapshotId` of the one after it.

## Recording Gaps

A `kind: gap` entry is a Recording Gap: a place where the user did
something, or may have, that the Recorder has no interaction for. It stands
in order among the entries of the visit it happened in:

```text
- kind: gap
  timestamp: 3340.088
  missed:
    type: fill
    targetSelector: internal:role=textbox[name="Email"i]
```

`missed` says what the Recorder knows of the input: Playwright's `type` and
`targetSelector` when Playwright reported it, and the `type` alone, such as
`click`, when it did not. With nothing known, the entry has no `missed`.
Its `timestamp` is when the input reached the page, or else when the
Recorder last read the page before it. With neither known, it comes after
the entries of its page's last visit, and its `timestamp` is the later of
the Recorder's last read of a page and the entry before it: where it stands,
not a moment the page was read.

A Recording Gap also stands where the Recorder lost something it cannot
place: a report of Playwright's it could not read, a step it could not keep,
or a part of its own work that failed. It comes after the last entry listed
when that happened, in the visit of the page that was open, or else of the
last visit, or first in the first visit when there was none yet, and its
`timestamp` is again the later of the Recorder's last read of a page and the
entry before it. It has `missed` only for a step it could not keep, and the
Recorder's own error as `detail`:

```text
- kind: gap
  timestamp: 4100.5
  detail: Cannot read properties of undefined (reading 'name')
```

`detail` says nothing about the user's flow: it is for a bug report to ayme.

A Recording Gap has no target, value or `changeTree`, and no entry in
`traceActionPoints`. The trace still has the input: open the snapshots of
the interactions around it, as [Discarded entries](#discarded-entries) says
for a discarded change, and its actions near its `timestamp`, as
[Use the trace](#use-the-trace) describes. When the trace and `missed` do
not tell you what the step was, ask the user. The user may have done the
action again after it: that is recorded as any step, where it was done.

## Incomplete entries

An entry's `incomplete` lists the parts of it the Recorder could not read
or work out, by their field names. A part that is listed and absent is
missing; one that is listed and present may be wrong. The rest of the entry
is as sound as any other, and an entry with no `incomplete` was recorded in
full.

- `changeTree` absent: what the step changed is missing. No later entry
  lists it, and it does not mean the step changed nothing.
- `changeTree` present: an element can be under another ref than in the
  rest of the package, or show as `<removed>` and `<added>` though the page
  kept it. For typing, a choice or an upload, it can stop at an earlier read
  of the page, or hold what the page changed just before the step.
- `targetRef` `null`: the step's element is known by its `targetSelector`
  only, or, with no `targetSelector` either, not at all: find it in the
  trace.
- `targetRef` with a ref: it can name an element near the one the user
  acted on.
- `files`: the user chose more files than the upload's `files` names. It
  names the first; ask the user which files the others were.
- `text`: typing's `text` may be missing its latest keys, as the Recorder
  could not read Playwright's last report of them. Read what was typed from
  the trace, or ask the user.

An entry with `detail` was left short by the Recorder's own error, which
`detail` holds: it says nothing about the user's flow, and is for a bug
report to ayme.

On a `kind: change` entry, `incomplete: [changeTree]` with a `changeTree`
means the same as on a step: it may be wrong. With no `changeTree`, the page
may have changed by itself there, and the Recorder could not read it or work
it out: what it changed, if anything, is missing. When recording resumed
there after a pause, the page may have loaded again: the same element can
have another ref after it than before. Such an entry has no entry in
`traceActionPoints`: open the snapshots of the interactions around it, as
[Discarded entries](#discarded-entries) says for a discarded one.

Read the page before and after such a step from the trace, by its entry in
`traceActionPoints`, as [Use the trace](#use-the-trace) describes. That
takes a `tracePath` and the entry's call ids; when the package lacks either,
ask the user what the step did. An assertion whose element was picked in a
read that failed has the call ids of the read it was placed at, not of that
one. In every case the step's `type`, its `targetSelector`
and the values the user entered are as Playwright reported them.

A visit's `incomplete: [baselineTree]` says its `baselineTree` falls short:
it is empty, as the page could not be read where the visit starts; or an
element can be under another ref there than in the rest of the package; or
the page a step led to could not be read at first, so what it showed right
then is missing, and the tree is a later read. With an empty one, a ref of
that visit first shows in a `changeTree`, or as a `targetRef` alone.

## Write page objects from the recording

Draft the playbook's test from the timeline first, then the smallest set of
page objects that can express it. When a step or a check cannot be expressed, change the
page objects, never the check. Design them by
[Page object design](references/page-object-design.md); the package shows its
evidence:

- Each visit is a page, by its URL path.
- A boundary that appears or disappears is an `<added>` or `<removed>`
  subtree in a Change Tree.
- A repeated structure shows as sibling subtrees of one shape.
- Part of the page that every visit repeats, such as a header, is the same
  element on every page.
- An action's parameters are the values the user entered, or derived from elements the user interacted with.

A recording shows one outcome of each action. When the app can end it another
way, such as with a validation error, and the recording does not show how to
tell the outcomes apart, ask the user before writing a return that depends on
the outcome.

Target selectors are candidates. Check each by
[Locator strategy](references/page-object-design.md#locator-strategy) and keep
one that meets it. Look in the trace for an element that has no candidate, or
whose candidate does not meet the strategy.

A click on an icon or on empty space can have only a candidate made of
generated ids or hashed class names, and no element in the trace that meets
the strategy. Do not invent a locator for it. Ask the user whether the click
matters to the flow.

### Plain or ayme page objects

The page objects are plain Playwright page objects, or ayme page objects,
whose actions also become tools: the `ayme` command offers them to a coding
agent, and the Inspector shows them on the page. Take the choice from the `Recorder` section of `ayme/CONVENTIONS.md`.
When it says nothing, ask the user with your first proposal of page objects,
and write the answer there, creating the file or the section when it is
missing, so later recordings follow it. Suggest ayme page
objects when the project has `@ayme-dev/ayme` or `ayme/page-objects.ts`, and
plain ones otherwise.

For ayme page objects:

- Set the project up as [Project setup](references/project-setup.md) says.
- Design the page objects as for plain ones, then mark them as
  [Page Object Models](references/ayme-page-objects.md) says. Each page's
  `path` is the URL path of its visits. List only the page classes, the ones
  that take a `Page`, in `ayme/page-objects.ts`.
- Before you hand over, check them in a Session: `<ayme> open <url>` at the
  recording's start, `<ayme> tools` lists the first page's actions, and
  `<ayme> close` ends the Session. In between, `<ayme> call` one action the
  user can take back, such as opening a dialog, when the page objects have
  one. Never call a `destructive` one.

## Use the trace

The recording's trace holds DOM snapshots of the page, as a rule one before
and one after each recorded interaction, with the real elements and their
attributes. Read it when a tree does not settle what a step did, or to find a
locator for an
element. Open it with the project's own Playwright, `npx playwright trace`,
run in the project's folder. The tool keeps the trace it opened in that
folder, so run every command of one lookup from there. It also writes its
logs to a `.playwright-cli/` folder there: keep that folder out of commits.

The trace also holds the network log: every request, with its timing,
headers and bodies. `trace requests` lists the requests with their method,
status and duration, and from Playwright 1.63 when each started, counted
from the start of the trace; `trace request <n>`, with `<n>` from that list,
shows one request in full: its headers, and the paths of its body files to
read. The list names a request by the last part of its path; `trace request`
shows its full URL.

`traceActionPoints` says where each interaction is in the trace. Its
`beforeSnapshotId` and `afterSnapshotId` are call ids, the trace's own names
for its calls, such as `mukz@44`. Pass them to `trace snapshot` as they are.
The `trace actions` list prints numbers, not these ids: `trace action <id>`
shows the call an id names.
A package from a Recorder before call ids has a number from the tool's
`trace actions` list there: pass it the same way. Open each
one the entry has with the `after` phase: each id names a small step the Recorder made
just after reading the page, so its `after` is the page at that moment. The
flag that picks the phase is `--phase` from Playwright 1.63 and `--name`
on 1.62; check the version with `npx playwright --version`.

Do not look for the user's steps by name in `trace actions`. The list shows
the Recorder's own calls: its reads of the page (`Aria snapshot`, then a
`snapshot_<n>` group whose one call inside is the one the package's id
names), and the mouse moves, presses and releases of the clicks it held
back and sent on. Keys the Recorder held back show as key presses; text the
user typed or pasted otherwise is not an action there. Go to a step by the
package's call ids.

```sh
npx playwright trace open ayme/recordings/rec_…/trace.zip   # the package's tracePath
npx playwright trace snapshot mukz@44 --phase after \
  eval "Object.fromEntries(['#count', 'button#add', 'main [data-test=\"cart\"]'].map(selector => [selector, document.querySelector(selector)?.cloneNode(false).outerHTML ?? null]))" \
  | sed -n '/^### Result/,/^### Ran/{//!p;}'
npx playwright trace close
```

```json
{
  "#count": "<p id=\"count\"></p>",
  "button#add": "<button id=\"add\"></button>",
  "main [data-test=\"cart\"]": null
}
```

`eval` runs the expression in the page of the snapshot and prints a report,
with the value between `### Result` and `### Ran Playwright code`; the `sed`
keeps only the value. `cloneNode(false)` returns an element's own tag and
attributes without its content; read `outerHTML` directly when you need what
is inside. An element the selector does not find comes back as `null`.

Each `trace snapshot` call takes about six seconds, because the tool starts a
browser to draw the snapshot. Collect everything you need from one snapshot
first, then read it in a single call, as above: one `eval` can return many
elements.

For a first look at a page whose selectors you do not know yet, read its body
without the elements that are not the app's: the Recorder's toolbar
(`ayme-recorder-toolbar`) and highlight (`ayme-recorder-highlight`), and
Playwright's own `x-pw-glass` and `template` elements, whose styles fill the
output.

```sh
npx playwright trace snapshot mukz@44 --phase after \
  eval "(() => { const body = document.body.cloneNode(true); body.querySelectorAll('ayme-recorder-toolbar, ayme-recorder-highlight, x-pw-glass, template, script, style').forEach((element) => element.remove()); return body.outerHTML; })()" \
  | sed -n '/^### Result/,/^### Ran/{//!p;}'
```

The trace does not carry the package's refs. Find an element by what the
package says of it:

- An interaction's target: its `targetSelector`, or, for a `pressOnly`
  click, which has none, its target's role and name in the tree, or its
  `pressedElement`. A CSS
  selector, such as `[data-test="username"]`, goes into `querySelector` as
  it is. A Playwright selector does not. `internal:role=button[name="Add item"i]`,
  `internal:text="Items:"i`, `internal:label=…` and `internal:testid=…` are
  what `getByRole`, `getByText`, `getByLabel` and `getByTestId` find; a
  trailing `i` means the text is matched ignoring case, as part of a longer
  text. In the snapshot, match the role and the text instead, for example
  `[...document.querySelectorAll('button')].filter(e => e.textContent.trim() === 'Add item')`.
- Any other node: its role, name and text in the tree, and its ancestors.
- A `targetRef` that is the nearest listed ancestor of the element the user
  acted on: read both, the element by `targetSelector` and the ancestor by its
  role and name, in the same call.

When an `<added>` node takes the place of a `<removed>` node with the same
role, the trace tells whether the page drew the same control again or put a
different element there. Read the removed node in the step's
`beforeSnapshotId` and the added node in its `afterSnapshotId`, each by its
role and name, with `cloneNode(false)` as above. The same tag and the same
stable attributes, such as an `id`, a test id or an `href`, at the same place
in the page, mean the same control drawn again. Anything else is a different
element.

`trace snapshot <number> --phase after snapshot` prints the page structure of
a snapshot with refs of its own; they are not the package's refs.

A step's "after" is the page a moment after it: the Recorder reads it once the
page stops changing, a couple of seconds after the step at most, or sooner
when the next step comes first. It shows what the step did right away, such
as a loading state, not always where the step ended up. A click whose page
left before that read has no `afterSnapshotId`, and its result is the next
visit's baseline. A page that goes on later, as an app that loads the next
page in the background does, has the click's `afterSnapshotId` on the page it
was on, and the next visit's baseline shows where it went. Whether the click
led there is the question the visit's `cause` paragraph tells you to check. A Recorded
Assertion has the same number in both, when the trace holds its snapshot. A pause is still part of the trace:
the trace has DOM snapshots of the page throughout, also of what was on the page
while recording was stopped, and what the user did then, typing included, can
show in them. The trace has no screenshots.

## Packages from the 0.1 Recorder

A package made by the 0.1 Recorder, `@ayme-dev/cli` 0.1, has text such as
`after@interaction_3` in `beforeSnapshotId` and `afterSnapshotId` rather than
a number. Read it with these differences:

- Its snapshots open only with that Recorder's own trace command.
  `npx playwright trace` opens the trace and lists its actions, but finds no
  snapshots in it. Use `npx @ayme-dev/cli@0.1 trace open latest`, then
  `npx @ayme-dev/cli@0.1 trace snapshot <interaction id> --name after eval …`,
  named by the interaction's `id`. An interaction's `before` cannot be read.
- In its trace each element carries its package ref as the attribute
  `__playwright_aria_ref__`, so `[__playwright_aria_ref__="e44"]` finds the
  node `e44` of that interaction's visit.
- An element the app re-created got a new ref, even when nothing about it
  changed: the same button can be `e44`, then `e137` after a click, as an
  `<added>` and a `<removed>` node. To tell whether they are the same control,
  read the removed ref in the snapshot of the interaction before and the
  added ref in this one's, and compare them as
  [Use the trace](#use-the-trace) describes.
- Some nodes have a `/locator:` line with a Playwright locator for that node:
  a candidate, like a target selector.
