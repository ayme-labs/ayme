import type {
  ChangeRow,
  CommandResult,
  EntryId,
  EntryPart,
  RecordedVisit,
  RecorderCommand,
  RecorderState,
  RecorderUpdate,
  ThemePreference,
  TimelineEntry,
} from "@ayme-dev/recorder/contract";
import { createPage } from "@ayme-dev/playwright-lite";
import { afterEach, expect, it, vi } from "vitest";
import { cdp, page as browserPage, userEvent } from "vitest/browser";

import type { WindowChannel } from "../channel";
import { RecorderWindow, type Entry } from "../../testing";
import { channelUrl, mountWindow } from "./mountWindow";
import { entryId } from "../../testing/ids";

// Component tests: the recorder window, mounted as its script mounts it,
// showing what a scripted channel tells, and read and pressed through its
// page objects on playwright-lite, as a person would use it.

const page = createPage();
const recorderWindow = new RecorderWindow(page);
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
  document.documentElement.classList.remove("dark");
  localStorage.clear();
  vi.restoreAllMocks();
});

/** A channel the test plays: it tells states, and keeps what is sent. */
function scriptedChannel(
  answer: () => Promise<CommandResult> = async () => "applied"
) {
  const listeners = new Set<(update: RecorderUpdate) => void>();
  const sent: RecorderCommand[] = [];
  let revision = 0;
  let latest: RecorderUpdate | undefined;
  const themes: ThemePreference[] = [];
  const channel: WindowChannel = {
    showTheme: (theme) => void themes.push(theme),
    send: (command) => {
      sent.push(command);
      return answer();
    },
    // As the recorder's channel does, a subscriber hears the full state
    // first.
    subscribe(listener) {
      listeners.add(listener);
      if (latest) listener(latest);
      return () => listeners.delete(listener);
    },
  };
  return {
    channel,
    sent,
    /** The themes the window told, in order. */
    themes,
    /** Tells the window a state, under the next revision or the one given. */
    tell(state: Partial<RecorderState>, at = ++revision) {
      const update = {
        revision: at,
        state: {
          visits: [],
          commands: [],
          url: null,
          ...state,
        },
      } as unknown as RecorderUpdate;
      latest = update;
      for (const listener of listeners) listener(update);
    },
  };
}

function mount(channel: WindowChannel) {
  const root = document.createElement("div");
  document.body.append(root);
  const unmount = mountWindow(root, channel);
  unmounts.push(() => {
    unmount();
    root.remove();
  });
}

/** The system's colour scheme, played by the test: it can change while the
 * window is open. */
function scheme(dark: boolean) {
  const listeners = new Set<() => void>();
  let matches = dark;
  vi.spyOn(globalThis, "matchMedia").mockImplementation(
    (query) =>
      ({
        get matches() {
          return query === "(prefers-color-scheme: dark)" && matches;
        },
        // Only a change of the scheme is told, as a browser tells it.
        addEventListener: (type: string, listener: () => void) =>
          type === "change" && listeners.add(listener),
        removeEventListener: (type: string, listener: () => void) =>
          type === "change" && listeners.delete(listener),
      }) as unknown as MediaQueryList
  );
  return {
    set(next: boolean) {
      matches = next;
      for (const listener of listeners) listener();
    },
    followed: () => listeners.size > 0,
  };
}

const isDark = () => document.documentElement.classList.contains("dark");

const login: RecordedVisit = {
  visitId: "visit_1",
  url: "http://shop.test/",
  cause: "initial",
  entries: [
    {
      kind: "interaction",
      id: entryId("interaction_1"),
      timestamp: 10,
      interaction: {
        id: entryId("interaction_1"),
        type: "fill",
        text: "secret_sauce",
        targetRef: "e3",
        targetSelector: '[data-test="password"]',
      },
      targetElement: 'textbox "Password"',
      changes: [
        {
          kind: "changed",
          element: 'textbox "Password"',
          changed: [{ property: "text", to: "secret_sauce" }],
        },
      ],
    },
  ],
};
const inventory: RecordedVisit = {
  visitId: "visit_2",
  url: "http://shop.test/inventory",
  cause: "navigate",
  entries: [
    {
      kind: "interaction",
      id: entryId("interaction_2"),
      timestamp: 20,
      interaction: {
        id: entryId("interaction_2"),
        type: "click",
        targetRef: "e9",
        targetSelector: '[data-test="add-to-cart"]',
      },
      targetElement: 'button "Add to cart"',
      changes: [
        { kind: "added", element: 'button "Remove"' },
        {
          kind: "changed",
          element: 'link "Cart"',
          changed: [{ property: "active", to: "true" }],
        },
      ],
    },
    {
      kind: "change",
      id: entryId("change_1"),
      timestamp: 30,
      changes: [{ kind: "removed", element: 'status "Saved"' }],
    },
    {
      kind: "interaction",
      id: entryId("interaction_3"),
      timestamp: 40,
      interaction: {
        id: entryId("interaction_3"),
        type: "assertVisible",
        targetRef: null,
        targetSelector: '[data-test="title"]',
      },
      changes: null,
    },
  ],
};

/** The window, its Visits read as a person reads them. */
async function visits() {
  return recorderWindow.timeline.visits();
}

it("says it is connecting, offers nothing and shows no Visit until the recorder's state comes", async () => {
  const { channel } = scriptedChannel();
  mount(channel);

  await expect
    .poll(() => recorderWindow.controls.status.textContent())
    .toBe("Connecting…");
  expect(await recorderWindow.controls.offered()).toEqual([]);
  expect(await recorderWindow.timeline.empty.textContent()).toBe(
    "No interactions recorded yet."
  );
});

it("offers Record when not recording, says nothing more, and sends Record when pressed", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);

  tell({ phase: "notRecording", commands: ["record"] });

  await expect
    .poll(() => recorderWindow.controls.offered())
    .toEqual(["Record"]);
  expect(await recorderWindow.controls.status.textContent()).toBe("");
  await recorderWindow.controls.recordButton.click();
  expect(sent).toEqual([{ type: "record" }]);
});

it("shows each Visit with its entries: their targets by role and name, and what changed in words", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);

  tell({ phase: "recording", visits: [login, inventory], commands: ["stop"] });

  await expect.poll(async () => (await visits()).length).toBe(2);
  const [first, second] = await visits();
  expect(await first!.heading.textContent()).toBe("Page 1");
  expect(await first!.start.textContent()).toBe(
    "Navigated to http://shop.test/"
  );
  const [fill] = await first!.entries();
  expect(await fill!.title.textContent()).toBe("Fill 'secret_sauce'");
  expect(await fill!.target.textContent()).toBe("textbox “Password”");
  // The selector shows on hover.
  expect(await fill!.target.getAttribute("title")).toBe(
    '[data-test="password"]'
  );
  expect(await fill!.whatChanged()).toEqual([
    {
      element: "textbox “Password”",
      effect: "text changed from empty to “secret_sauce”",
    },
  ]);
  const [click, change, assertion] = await second!.entries();
  expect(await click!.whatChanged()).toEqual([
    { element: "button “Remove”", effect: "appeared" },
    { element: "link “Cart”", effect: "became active" },
  ]);
  expect(await change!.title.textContent()).toBe("Element removed");
  expect(await change!.target.count()).toBe(0);
  expect(await assertion!.title.textContent()).toBe("Assert");
  // A target the engine gives no words for reads "element", never its raw
  // selector, which shows on hover as the last fallback.
  expect(await assertion!.target.textContent()).toBe("element");
  expect(await assertion!.target.getAttribute("title")).toBe(
    '[data-test="title"]'
  );
  expect(await recorderWindow.timeline.empty.count()).toBe(0);
});

it("shows a Recording Gap as a row of its own at its place, with one sentence whatever made it, and joins it to the rows around it", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const [click, change, assertion] = inventory.entries;

  tell({
    phase: "recording",
    visits: [
      {
        ...inventory,
        entries: [
          click!,
          { kind: "gap", id: entryId("gap_1"), timestamp: 25 },
          change!,
          assertion!,
          { kind: "gap", id: entryId("gap_2"), timestamp: 45 },
          // A step the engine could not take into its timeline, noticed
          // after the last entry listed: what it missed and its error are
          // the package's alone.
          { kind: "gap", id: entryId("gap_3"), timestamp: 45 },
        ],
      },
    ],
    commands: ["stop"],
  });

  await expect.poll(async () => (await visits()).length).toBe(1);
  const [visit] = await visits();
  expect(await visit!.order()).toEqual([
    "interaction",
    "gap",
    "change",
    "interaction",
    "gap",
    "gap",
  ]);
  const sentence =
    "Something you did here may not be recorded. If it matters, do it again.";
  const gaps = await visit!.gaps();
  expect(await Promise.all(gaps.map((gap) => gap.read()))).toEqual([
    sentence,
    sentence,
    sentence,
  ]);
  // It is not one of the entries: it is no step.
  expect(await visit!.entries()).toHaveLength(3);
  // A line below every icon but the last: the start's, then each row's.
  expect(await recorderWindow.timeline.lines.count()).toBe(6);
});

it("says above the first page, from before the first step and after Clear, that the project's Playwright is newer than supported, and nothing when it is not", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const newer = { version: "1.99.0", supportedUpTo: "1.66" };
  const said =
    "Playwright 1.99.0 is newer than ayme supports (up to 1.66). Recording works, but a step may be missed or misread.";

  tell({ phase: "notRecording", commands: ["record"], playwright: newer });

  await expect.poll(() => recorderWindow.timeline.setupNoteText()).toBe(said);
  expect(await recorderWindow.timeline.empty.count()).toBe(1);

  tell({
    phase: "recording",
    commands: ["stop"],
    visits: [login],
    playwright: newer,
  });
  await expect.poll(async () => (await visits()).length).toBe(1);
  expect(await recorderWindow.timeline.setupNoteText()).toBe(said);
  expect(await recorderWindow.timeline.setupFirst()).toBe(true);

  // As after Clear: the recording is gone, the project's Playwright is not.
  tell({ phase: "notRecording", commands: ["record"], playwright: newer });
  await expect.poll(async () => (await visits()).length).toBe(0);
  expect(await recorderWindow.timeline.setupNoteText()).toBe(said);

  tell({ phase: "notRecording", commands: ["record"] });
  await expect.poll(() => recorderWindow.timeline.setupNoteText()).toBeNull();
});

it("says on a step whose changes are missing that they are, in place of its change rows, and nothing on any other step", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  /** A click, with what it changed and the parts it falls short on. */
  const step = (
    id: string,
    changes: readonly ChangeRow[] | null,
    incomplete?: readonly EntryPart[]
  ): TimelineEntry => ({
    kind: "interaction",
    id: entryId(id),
    timestamp: 10,
    interaction: {
      id: entryId(id),
      type: "click",
      targetRef: null,
      targetSelector: '[data-test="add-to-cart"]',
    },
    targetElement: 'button "Add to cart"',
    changes,
    ...(incomplete ? { incomplete } : {}),
  });
  const rows: readonly ChangeRow[] = [
    { kind: "added", element: 'button "Remove"' },
  ];

  tell({
    phase: "recording",
    commands: ["stop"],
    visits: [
      {
        visitId: "visit_1",
        url: "http://shop.test/",
        cause: "initial",
        entries: [
          step("interaction_1", null, ["targetRef", "changeTree"]),
          // There, and may be wrong: for the agent alone.
          step("interaction_2", rows, ["changeTree"]),
          step("interaction_3", null, ["targetRef"]),
          // An upload whose file names were read only in part: for the
          // agent alone.
          step("interaction_6", rows, ["files"]),
          // It changed nothing.
          step("interaction_4", null),
          // Typing that may lack its latest keys: for the agent alone.
          step("interaction_5", rows, ["text"]),
          {
            kind: "change",
            id: entryId("change_1"),
            timestamp: 50,
            changes: rows,
            incomplete: ["changeTree"],
          },
        ],
      },
    ],
  });

  await expect.poll(async () => (await visits()).length).toBe(1);
  const [missing, mayBeWrong, noTarget, files, unchanged, textLost, change] =
    await (await visits())[0]!.entries();
  expect(await missing!.noteText()).toBe(
    "What changed after this step is missing. If it matters, discard the step and do it again."
  );
  expect(await missing!.whatChangedList.count()).toBe(0);
  for (const entry of [
    mayBeWrong!,
    noTarget!,
    files!,
    unchanged!,
    textLost!,
    change!,
  ])
    expect(await entry.noteText()).toBeNull();
  expect(await mayBeWrong!.whatChanged()).toEqual([
    { element: "button “Remove”", effect: "appeared" },
  ]);
});

it("says on a step whose changes it cannot list that the Recording Package has them, in place of its rows, apart from a step whose changes are missing", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  /** A click whose changes are not listed: there and unlisted, or
   * missing. */
  const click = (id: string, missing = false): TimelineEntry => ({
    kind: "interaction",
    id: entryId(id),
    timestamp: 10,
    interaction: {
      id: entryId(id),
      type: "click",
      targetRef: "e2",
      targetSelector: '[data-test="add-to-cart"]',
    },
    targetElement: 'button "Add to cart"',
    ...(missing
      ? { changes: null, incomplete: ["changeTree"] }
      : { changes: [], changesNotListed: true }),
  });

  tell({
    phase: "recording",
    commands: ["stop"],
    visits: [
      {
        visitId: "visit_1",
        url: "http://shop.test/",
        cause: "initial",
        entries: [
          click("interaction_1"),
          {
            kind: "change",
            id: entryId("change_1"),
            timestamp: 20,
            changes: [],
            changesNotListed: true,
          },
          click("interaction_2", true),
        ],
      },
    ],
  });

  await expect.poll(async () => (await visits()).length).toBe(1);
  const [unlisted, ownChange, missing] = await (await visits())[0]!.entries();
  for (const entry of [unlisted!, ownChange!]) {
    expect(await entry.noteText()).toBe(
      "These changes cannot be shown here. The Recording Package has them."
    );
    expect(await entry.whatChangedList.count()).toBe(0);
    expect(await entry.noteAsks()).toBe(false);
  }
  expect(await missing!.noteAsks()).toBe(true);
});

it("says under the heading of a page that breaks Playwright's reports that what the person does there may not be recorded, and nowhere else", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  // A step's own note is not the page's banner.
  const unlisted = (id: string): TimelineEntry => ({
    kind: "change",
    id: entryId(id),
    timestamp: 20,
    changes: [],
    changesNotListed: true,
  });
  const broken: RecordedVisit = {
    visitId: "visit_2",
    url: "http://shop.test/legacy",
    cause: "navigate",
    inputsNotRecorded: true,
    entries: [unlisted("change_2")],
  };

  tell({
    phase: "recording",
    commands: ["stop"],
    visits: [{ ...login, entries: [unlisted("change_1")] }, broken],
    playwright: { version: "1.99.0", supportedUpTo: "1.66" },
  });

  await expect.poll(async () => (await visits()).length).toBe(2);
  const [first, second] = await visits();
  expect(await second!.banner()).toBe(
    "What you do on this page may not be recorded. Tell your agent what you did here."
  );
  expect(await second!.bannerUnderHeading()).toBe(true);
  expect(await first!.banner()).toBeNull();
  // The setup's banner says only what holds for the whole recording.
  expect(await recorderWindow.timeline.setupNoteText()).toBe(
    "Playwright 1.99.0 is newer than ayme supports (up to 1.66). Recording works, but a step may be missed or misread."
  );
});

it("says a Visit that a new page started was opened", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const opened: RecordedVisit = {
    visitId: "visit_3",
    url: "http://shop.test/help",
    cause: "openPage",
    entries: [],
  };

  tell({ phase: "recording", visits: [login, opened], commands: ["stop"] });

  await expect.poll(async () => (await visits()).length).toBe(2);
  const [, second] = await visits();
  expect(await second!.start.textContent()).toBe(
    "Opened http://shop.test/help"
  );
});

it("joins each icon of a Visit to the next by a line", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);

  tell({ phase: "recording", visits: [login, inventory], commands: ["stop"] });

  await expect.poll(async () => (await visits()).length).toBe(2);
  // A line below every icon but the last of its Visit: 1 in the first
  // Visit (its start, to its one entry) and 3 in the second.
  expect(await recorderWindow.timeline.lines.count()).toBe(4);
});

/** A Visit of `count` clicks, each with what it changed, but for the
 * newest when `changed` is false: what it changed comes later. */
function clicks(count: number, changed = true): RecordedVisit {
  return {
    visitId: "visit_1",
    url: "http://shop.test/",
    cause: "initial",
    entries: Array.from({ length: count }, (_, index) => ({
      kind: "interaction" as const,
      id: entryId(`interaction_${index + 1}`),
      timestamp: index,
      interaction: {
        id: entryId(`interaction_${index + 1}`),
        type: "click" as const,
        targetRef: `e${index + 1}`,
        targetSelector: `[data-test="item-${index + 1}"]`,
      },
      targetElement: `button "Item ${index + 1}"`,
      changes:
        changed || index < count - 1
          ? [
              {
                kind: "added" as const,
                element: `listitem "Item ${index + 1}"`,
              },
            ]
          : null,
    })),
  };
}

/** The steps of the window's one Visit, once it shows `count` of them. */
async function stepsShown(count: number) {
  const [visit] = await visits();
  const steps = (await visit?.steps()) ?? [];
  return steps.length === count ? steps : null;
}

/** Whether the window shows the whole of its newest step, the `count`th,
 * with what it changed when `changed`. */
async function showsNewest(count: number, changed: boolean) {
  const newest = (await stepsShown(count))?.at(-1);
  if (!newest) return false;
  if ((await newest.whatChangedList.count()) !== Number(changed)) return false;
  return newest.isInView();
}

it("follows each new step while the person is at the end, and what it changed when that comes after it", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);

  // Enough steps to run past the window's end.
  for (let count = 1; count <= 20; count++) {
    tell({
      phase: "recording",
      visits: [clicks(count, false)],
      commands: ["stop"],
    });
    await expect.poll(() => showsNewest(count, false)).toBe(true);
    tell({ phase: "recording", visits: [clicks(count)], commands: ["stop"] });
    await expect.poll(() => showsNewest(count, true)).toBe(true);
  }
  expect(await recorderWindow.scrolled()).toBeGreaterThan(0);
});

it("leaves a person who scrolled up where they are as steps come, and follows again once they are back at the end", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const record = (count: number) =>
    tell({ phase: "recording", visits: [clicks(count)], commands: ["stop"] });
  record(20);
  await expect.poll(() => showsNewest(20, true)).toBe(true);

  await userEvent.keyboard("{Home}");
  await expect.poll(() => recorderWindow.scrolled()).toBe(0);
  record(21);
  record(22);

  await expect.poll(async () => (await stepsShown(22)) !== null).toBe(true);
  const steps = (await stepsShown(22))!;
  expect(await recorderWindow.scrolled()).toBe(0);
  expect(await steps[0]!.isInView()).toBe(true);
  expect(await steps.at(-1)!.isInView()).toBe(false);

  await userEvent.keyboard("{End}");
  // The person's own scroll takes a moment: they are back once it rests at
  // the end, which is later than the last step coming into view.
  await expect.poll(() => recorderWindow.atEnd()).toBe(true);
  record(23);
  await expect.poll(() => showsNewest(23, true)).toBe(true);
});

/** The person does not ask for less motion, as the component tests'
 * browser does. */
function fullMotion() {
  const asked = matchMedia.bind(globalThis);
  vi.spyOn(globalThis, "matchMedia").mockImplementation((query) =>
    query === "(prefers-reduced-motion: reduce)"
      ? ({
          matches: false,
          addEventListener: () => {},
          removeEventListener: () => {},
        } as unknown as MediaQueryList)
      : asked(query)
  );
}

/** How far down the window is scrolled on each frame for `ms`, and when. */
async function scrollEachFrame(ms: number) {
  const tops: number[] = [];
  const times: number[] = [];
  const until = performance.now() + ms;
  while (performance.now() < until) {
    times.push(await new Promise<number>(requestAnimationFrame));
    tops.push(await recorderWindow.scrolled());
  }
  return Object.assign(tops, { times });
}

it("glides to a new step over several frames and a quarter of a second or more, down only, and comes to rest with it in view", async () => {
  fullMotion();
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const record = (count: number) =>
    tell({ phase: "recording", visits: [clicks(count)], commands: ["stop"] });
  record(20);
  await expect.poll(() => showsNewest(20, true)).toBe(true);
  const before = await recorderWindow.scrolled();

  record(21);
  const tops = await scrollEachFrame(800);

  expect(new Set(tops).size).toBeGreaterThan(5);
  // It takes its time, rather than a few long strides.
  const moved = tops.map((top, index) => top !== (tops[index - 1] ?? before));
  const took =
    tops.times[moved.lastIndexOf(true)]! - tops.times[moved.indexOf(true)]!;
  expect(took).toBeGreaterThan(250);
  expect(tops.every((top, index) => top >= (tops[index - 1] ?? before))).toBe(
    true
  );
  expect(tops.slice(-5)).toEqual(Array(5).fill(tops.at(-1)));
  expect(await showsNewest(21, true)).toBe(true);
});

/** The time of each animation frame the window runs from now on. */
function windowFrames() {
  const times: number[] = [];
  const asked = requestAnimationFrame.bind(globalThis);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((callback) =>
    asked((now) => {
      times.push(now);
      callback(now);
    })
  );
  return times;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("carries one glide on when what a step changed comes during it, and runs no frames once at rest", async () => {
  fullMotion();
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "recording", visits: [clicks(20)], commands: ["stop"] });
  await expect.poll(() => showsNewest(20, true)).toBe(true);
  const frames = windowFrames();

  tell({ phase: "recording", visits: [clicks(21, false)], commands: ["stop"] });
  await wait(100);
  tell({ phase: "recording", visits: [clicks(21)], commands: ["stop"] });
  await expect.poll(() => showsNewest(21, true)).toBe(true);
  await wait(800);

  const glided = frames.length;
  expect(glided).toBeGreaterThan(5);
  // One glide: never two frames of the window's at one time.
  expect(new Set(frames).size).toBe(glided);
  await wait(200);
  expect(frames.length).toBe(glided);
});

it("goes to a new step at once when the person asks for less motion", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const record = (count: number) =>
    tell({ phase: "recording", visits: [clicks(count)], commands: ["stop"] });
  record(20);
  await expect.poll(() => showsNewest(20, true)).toBe(true);
  const before = await recorderWindow.scrolled();

  record(21);
  const tops = await scrollEachFrame(300);

  expect(new Set(tops.filter((top) => top !== before)).size).toBe(1);
  expect(await showsNewest(21, true)).toBe(true);
});

it("glides on from where the person scrolled down to during a glide, and keeps following", async () => {
  fullMotion();
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const record = (count: number) =>
    tell({ phase: "recording", visits: [clicks(count)], commands: ["stop"] });
  record(20);
  await expect.poll(() => showsNewest(20, true)).toBe(true);

  record(21);
  await scrollEachFrame(50);
  // As a turn of the wheel does: at once, and past where the glide is.
  scrollBy(0, 200);
  const reached = await recorderWindow.scrolled();
  const tops = await scrollEachFrame(800);
  record(22);

  expect(tops.every((top) => top >= reached)).toBe(true);
  await expect.poll(() => showsNewest(22, true)).toBe(true);
});

it("stops gliding when the person scrolls up during it", async () => {
  fullMotion();
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const record = (count: number) =>
    tell({ phase: "recording", visits: [clicks(count)], commands: ["stop"] });
  record(20);
  await expect.poll(() => showsNewest(20, true)).toBe(true);

  record(21);
  await scrollEachFrame(50);
  const gliding = await recorderWindow.scrolled();
  await userEvent.keyboard("{Home}");
  // The person's own scroll takes a moment. It moves from where the glide
  // had got to, which can be a frame further than it showed.
  await scrollEachFrame(500);
  const left = await recorderWindow.scrolled();

  expect(left).toBeLessThan(gliding / 2);
  expect((await scrollEachFrame(600)).every((top) => top === left)).toBe(true);
});

it("highlights the element of a chip of any Visit while it is hovered, and clears it when left", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  tell({
    phase: "recording",
    visits: [login, inventory],
    commands: ["stop", "highlight", "clearHighlight"],
  });
  await expect.poll(async () => (await visits()).length).toBe(2);
  const [fill] = await (await visits())[0]!.entries();
  const [row] = await fill!.changes();
  const [click] = await (await visits())[1]!.entries();
  const [, second] = await click!.changes();

  await click!.target.hover();
  await second!.element.hover();
  // An earlier Visit's: the engine looks for it on the page as it is now.
  await fill!.target.hover();
  await row!.element.hover();
  await click!.title.hover();

  expect(sent).toEqual([
    { type: "highlight", entry: entryId("interaction_2") },
    { type: "clearHighlight" },
    { type: "highlight", entry: entryId("interaction_2"), row: 1 },
    { type: "clearHighlight" },
    { type: "highlight", entry: entryId("interaction_1") },
    { type: "clearHighlight" },
    { type: "highlight", entry: entryId("interaction_1"), row: 0 },
    { type: "clearHighlight" },
  ]);
});

it("asks for no highlight when it does not apply", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "paused", visits: [login, inventory], commands: ["continue"] });
  await expect.poll(async () => (await visits()).length).toBe(2);
  const [click] = await (await visits())[1]!.entries();
  const [row] = await click!.changes();

  await click!.target.hover();
  await row!.element.hover();
  await click!.title.hover();

  expect(sent).toEqual([]);
});

/** A list page after a click on "Closed": three items of "Issues" went out
 * and one came in, two came into another list of the same name, and a
 * button's cursor alone changed. */
const issues = { ref: "e2", name: "Issues" };
const pinned = { ref: "e6", name: "Issues" };
const listed: RecordedVisit = {
  visitId: "visit_1",
  url: "http://shop.test/issues",
  cause: "initial",
  entries: [
    {
      kind: "interaction",
      id: entryId("interaction_1"),
      timestamp: 10,
      interaction: {
        id: entryId("interaction_1"),
        type: "click",
        targetRef: "e9",
        targetSelector: 'internal:role=tab[name="Closed"s]',
      },
      targetElement: 'tab "Closed"',
      changes: [
        {
          kind: "changed",
          element: 'button "New issue"',
          changed: [{ property: "cursor", to: "pointer" }],
        },
        {
          kind: "removed",
          element: 'listitem "Open one"',
          role: "listitem",
          parent: issues,
        },
        {
          kind: "changed",
          element: 'tab "Closed"',
          changed: [{ property: "selected", to: "true" }],
        },
        {
          kind: "removed",
          element: 'listitem "Open two"',
          role: "listitem",
          parent: issues,
        },
        {
          kind: "added",
          element: 'listitem "Closed one"',
          role: "listitem",
          parent: issues,
        },
        {
          kind: "removed",
          element: 'listitem "Open three"',
          role: "listitem",
          parent: issues,
        },
        {
          kind: "added",
          element: 'listitem "Pinned one"',
          role: "listitem",
          parent: pinned,
        },
        {
          kind: "added",
          element: 'listitem "Pinned two"',
          role: "listitem",
          parent: pinned,
        },
      ],
    },
    {
      kind: "change",
      id: entryId("change_1"),
      timestamp: 20,
      changes: [
        {
          kind: "changed",
          element: 'link "Help"',
          changed: [{ property: "cursor" }],
        },
      ],
    },
  ],
};

it("folds three or more elements of one role that went in or out of one named parent into one collapsed row, which expands to each of them, and keeps two such elements, and another parent's of the same name, as rows of their own", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "recording", visits: [listed], commands: ["stop"] });
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [click] = await (await visits())[0]!.entries();

  expect(await click!.whatChanged()).toEqual([
    {
      element: "4 listitems",
      effect: "3 removed from, 1 appeared in “Issues”",
    },
    { element: "tab “Closed”", effect: "became selected" },
    { element: "listitem “Pinned one”", effect: "appeared" },
    { element: "listitem “Pinned two”", effect: "appeared" },
  ]);
  const [folded] = await click!.changes();
  expect(await folded!.isExpanded()).toBe(false);
  expect(await folded!.foldedList.count()).toBe(0);

  await folded!.expand();

  expect(await folded!.isExpanded()).toBe(true);
  expect(await folded!.whatFolded()).toEqual([
    { element: "listitem “Open one”", effect: "was removed" },
    { element: "listitem “Open two”", effect: "was removed" },
    { element: "listitem “Closed one”", effect: "appeared" },
    { element: "listitem “Open three”", effect: "was removed" },
  ]);
});

it("keeps the same row expanded when a later update puts another folded row before it", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "recording", visits: [listed], commands: ["stop"] });
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [issuesRow] = await (
    await (await visits())[0]!.entries()
  )[0]!.changes();
  await issuesRow!.expand();

  // The step is still live: its rows come again, with a toolbar's buttons
  // first.
  const [click, change] = listed.entries;
  if (click?.kind !== "interaction") throw new Error("Not a step.");
  const toolbar = { ref: "e20", name: "Toolbar" };
  const buttons = ["Bold", "Italic", "Link"].map((name) => ({
    kind: "added" as const,
    element: `button "${name}"`,
    role: "button",
    parent: toolbar,
  }));
  tell({
    phase: "recording",
    visits: [
      {
        ...listed,
        entries: [
          { ...click, changes: [...buttons, ...click.changes!] },
          change!,
        ],
      },
    ],
    commands: ["stop"],
  });

  const [entry] = await (await visits())[0]!.entries();
  await expect
    .poll(async () => (await entry!.whatChanged())[0]!.element)
    .toBe("3 buttons");
  const [buttonsRow, listRow] = await entry!.changes();
  expect(await buttonsRow!.isExpanded()).toBe(false);
  expect(await listRow!.isExpanded()).toBe(true);
});

it("highlights the element of each row an expanded row folds while it is hovered, by its place among the entry's rows", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  tell({
    phase: "recording",
    visits: [listed],
    commands: ["stop", "highlight", "clearHighlight"],
  });
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [click] = await (await visits())[0]!.entries();
  const [folded] = await click!.changes();

  // The row that folds them asks nothing of its own.
  await folded!.element.hover();
  await folded!.expand();
  const [, second, third] = await folded!.folded();
  await second!.element.hover();
  await third!.element.hover();
  await click!.title.hover();

  expect(sent).toEqual([
    { type: "highlight", entry: entryId("interaction_1"), row: 3 },
    { type: "clearHighlight" },
    { type: "highlight", entry: entryId("interaction_1"), row: 4 },
    { type: "clearHighlight" },
  ]);
});

it("shows what appeared inside an element whose only change is the cursor, folded, without a row for the cursor", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const list = { ref: "e2", name: "Issues" };
  const pointed: RecordedVisit = {
    ...listed,
    entries: [
      {
        kind: "change",
        id: entryId("change_2"),
        timestamp: 30,
        changes: [
          {
            kind: "changed",
            element: 'list "Issues"',
            changed: [{ property: "cursor", to: "pointer" }],
          },
          ...["B", "C", "D"].map((name) => ({
            kind: "added" as const,
            element: `listitem "${name}"`,
            role: "listitem",
            parent: list,
          })),
        ],
      },
    ],
  };
  tell({ phase: "recording", visits: [pointed], commands: ["stop"] });
  await expect.poll(async () => (await visits()).length).toBe(1);

  const [change] = await (await visits())[0]!.entries();
  expect(await change!.title.textContent()).toBe("3 elements appeared");
  expect(await change!.whatChanged()).toEqual([
    { element: "3 listitems", effect: "appeared in “Issues”" },
  ]);
});

it("clears the highlight when a row is collapsed while one it folds is hovered", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  tell({
    phase: "recording",
    visits: [listed],
    commands: ["stop", "highlight", "clearHighlight"],
  });
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [click] = await (await visits())[0]!.entries();
  const [folded] = await click!.changes();
  await folded!.expand();
  const [first] = await folded!.folded();

  await first!.element.hover();
  // By the keyboard, the mouse still on the row it folds.
  await folded!.element.press("Enter");

  await expect.poll(() => folded!.isExpanded()).toBe(false);
  expect(sent).toEqual([
    { type: "highlight", entry: entryId("interaction_1"), row: 1 },
    { type: "clearHighlight" },
  ]);
});

it("asks nothing when a row is collapsed while highlighting does not apply", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "paused", visits: [listed], commands: ["continue"] });
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [click] = await (await visits())[0]!.entries();
  const [folded] = await click!.changes();
  await folded!.expand();

  await folded!.element.press("Enter");

  await expect.poll(() => folded!.isExpanded()).toBe(false);
  expect(sent).toEqual([]);
});

it("lists no row for an element whose only change is the cursor, and does not show a change no Interaction made that is left with no rows", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "recording", visits: [listed], commands: ["stop"] });
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [visit] = await visits();

  const entries = await visit!.entries();
  expect(entries).toHaveLength(1);
  const elements = (await entries[0]!.whatChanged()).map(
    ({ element }) => element
  );
  expect(elements).not.toContain("button “New issue”");
  // Its icon joins nothing below it.
  expect(await recorderWindow.timeline.lines.count()).toBe(1);
});

it("shows a chip that can highlight its element with a crosshair, and one that cannot without, in the same border", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  /** How a chip shows that it can be hovered: by the pointer over it. */
  const look = (chip: Entry["target"]) =>
    chip.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        cursor: style.cursor,
        border: `${style.borderTopWidth} ${style.borderTopStyle}`,
      };
    });
  tell({
    phase: "recording",
    visits: [login, inventory],
    commands: ["stop", "highlight", "clearHighlight"],
  });
  await expect.poll(async () => (await visits()).length).toBe(2);
  const [click] = await (await visits())[1]!.entries();
  const [row] = await click!.changes();

  expect(await look(click!.target)).toEqual({
    cursor: "crosshair",
    border: "1px solid",
  });
  expect(await look(row!.element)).toEqual({
    cursor: "crosshair",
    border: "1px solid",
  });

  tell({ phase: "paused", visits: [login, inventory], commands: ["continue"] });
  await expect
    .poll(() => look(click!.target))
    .toEqual({
      cursor: "auto",
      border: "1px solid",
    });
  expect(await look(row!.element)).toEqual({
    cursor: "auto",
    border: "1px solid",
  });
});

it("shows a chip whose highlight finds no element on the page dashed and without a crosshair, and as before once one is found, at the one size throughout", async () => {
  let result: CommandResult = "notFound";
  const { channel, tell } = scriptedChannel(async () => result);
  mount(channel);
  const look = (chip: Entry["target"]) =>
    chip.evaluate((element) => {
      const style = getComputedStyle(element);
      const { width, height } = element.getBoundingClientRect();
      return {
        cursor: style.cursor,
        border: style.borderTopStyle,
        size: { width, height },
      };
    });
  tell({
    phase: "recording",
    visits: [login, inventory],
    commands: ["stop", "highlight", "clearHighlight"],
  });
  await expect.poll(async () => (await visits()).length).toBe(2);
  const [click] = await (await visits())[1]!.entries();
  const { size } = await look(click!.target);

  await click!.target.hover();
  await expect
    .poll(() => look(click!.target))
    .toEqual({ cursor: "auto", border: "dashed", size });

  result = "applied";
  await (await visits())[0]!.heading.hover();
  await click!.target.hover();
  await expect
    .poll(() => look(click!.target))
    .toEqual({ cursor: "crosshair", border: "solid", size });
});

it("leaves a chip as the last answer left it when a hover is answered 'ignored', as one a later highlight replaced", async () => {
  let result: CommandResult = "applied";
  const { channel, tell } = scriptedChannel(async () => result);
  mount(channel);
  tell({
    phase: "recording",
    visits: [login, inventory],
    commands: ["stop", "highlight", "clearHighlight"],
  });
  await expect.poll(async () => (await visits()).length).toBe(2);
  const [click] = await (await visits())[1]!.entries();
  const highlights = () => click!.target.getAttribute("data-highlights");
  await click!.target.hover();
  await expect.poll(highlights).toBe("true");

  result = "ignored";
  await (await visits())[0]!.heading.hover();
  await click!.target.hover();
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(await highlights()).toBe("true");
});

it("gives a chip no keyboard focus, and no background of its own when hovered", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({
    phase: "recording",
    visits: [login, inventory],
    commands: ["stop", "highlight", "clearHighlight"],
  });
  await expect.poll(async () => (await visits()).length).toBe(2);
  const [click] = await (await visits())[1]!.entries();
  const background = () =>
    click!.target.evaluate(
      (element) => getComputedStyle(element).backgroundColor
    );
  const resting = await background();

  expect(await click!.target.evaluate((element) => element.tabIndex)).toBe(-1);
  await click!.target.hover();
  expect(await background()).toBe(resting);
});

it("shows a fill still being typed as any other step: nothing marks it", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const fillEntry = login.entries[0] as Extract<
    RecordedVisit["entries"][number],
    { kind: "interaction" }
  >;
  const typing = {
    ...login,
    entries: [
      {
        ...fillEntry,
        interaction: { ...fillEntry.interaction, text: "secret" },
        // Shown before the page is read again: no changes yet.
        changes: null,
      },
    ],
  } as RecordedVisit;
  tell({ phase: "recording", visits: [typing], commands: ["stop"] });
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [live] = await (await visits())[0]!.entries();
  const shownLive = {
    title: await live!.title.textContent(),
    target: await live!.target.textContent(),
    look: await live!.look(),
  };

  // The same fill once it is final, with what it changed.
  tell({
    phase: "recording",
    visits: [{ ...login, entries: [fillEntry] }],
    commands: ["stop"],
  });
  await expect
    .poll(async () =>
      (await (await visits())[0]!.entries())[0]!.title.textContent()
    )
    .toBe("Fill 'secret_sauce'");
  const [final] = await (await visits())[0]!.entries();

  expect(shownLive).toEqual({
    title: "Fill 'secret'",
    target: "textbox “Password”",
    look: await final!.look(),
  });
  expect(shownLive.look).toMatchObject({ busy: null, live: null });
});

it("offers Stop, Assert visibility, Clear and Finish while recording, and sends each", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);

  tell({
    phase: "recording",
    commands: ["stop", "clear", "finish", "assertVisibility"],
  });

  await expect
    .poll(() => recorderWindow.controls.offered())
    .toEqual(["Stop", "Clear", "Finish"]);
  expect(await recorderWindow.controls.status.textContent()).toBe("");
  expect(await recorderWindow.controls.assertVisibility.isEnabled()).toBe(true);
  expect(await recorderWindow.controls.picking()).toBe(false);
  await recorderWindow.controls.stopButton.click();
  await recorderWindow.controls.assertVisibility.click();
  await recorderWindow.controls.clearButton.click();
  await recorderWindow.controls.finishButton.click();
  expect(sent).toEqual([
    { type: "stop" },
    { type: "assertVisibility" },
    { type: "clear" },
    { type: "finish" },
  ]);
});

/** A control's fill, once it has eased to it. */
const fill = (control: RecorderWindow["controls"]["assertVisibility"]) =>
  control.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map(({ finished }) => finished));
    return getComputedStyle(element).backgroundColor;
  });

/** A person's pointer over an entry's title, as trusted input: only that
 * makes the page's hover styles apply. */
const personHovers = (entry: EntryId) =>
  userEvent.hover(document.querySelector(`[data-entry="${entry}"] h3`)!);

it("shows Assert visibility filled while Playwright picks, and leaves it when pressed", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "recording", commands: ["stop", "assertVisibility"] });
  await expect.poll(() => recorderWindow.controls.picking()).toBe(false);
  const off = await fill(recorderWindow.controls.assertVisibility);

  tell({
    phase: "recording",
    picking: true,
    commands: ["stop", "leaveAssertVisibility"],
  } as Partial<RecorderState>);

  await expect.poll(() => recorderWindow.controls.picking()).toBe(true);
  await expect
    .poll(() => fill(recorderWindow.controls.assertVisibility))
    .not.toBe(off);
  await recorderWindow.controls.assertVisibility.click();
  expect(sent).toEqual([{ type: "leaveAssertVisibility" }]);
});

it("offers Continue recording while paused, and a quiet Discard on an entry only while it is hovered or has focus", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  tell({
    phase: "paused",
    visits: [inventory],
    commands: ["continue", "clear", "finish", "discard", "restore"],
  });
  await expect
    .poll(() => recorderWindow.controls.offered())
    .toEqual(["Continue recording", "Clear", "Finish"]);
  const [click, change] = await (await visits())[0]!.entries();
  const shown = (entry: typeof click) =>
    entry!.discardButton.evaluate(async (button) => {
      await Promise.all(button.getAnimations().map(({ finished }) => finished));
      return getComputedStyle(button).opacity;
    });

  await expect.poll(() => shown(click)).toBe("0");
  await personHovers(entryId("interaction_2"));
  await expect.poll(() => shown(click)).toBe("1");
  // A keyboard reaches it too: it is in the Tab order, and shows on focus.
  expect(await change!.discardButton.getAttribute("tabindex")).toBeNull();
  await change!.discardButton.focus();
  await expect.poll(() => shown(change)).toBe("1");

  await click!.discardButton.click();
  await recorderWindow.controls.continueButton.click();
  expect(sent).toEqual([
    { type: "discard", entry: entryId("interaction_2") },
    { type: "continue" },
  ]);
});

it("strikes a discarded entry through, hides what it changed, and restores it from its undo icon", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  const discarded: RecordedVisit = {
    ...inventory,
    entries: [
      { ...inventory.entries[0]!, discarded: true },
      ...inventory.entries.slice(1),
    ],
  };

  tell({
    phase: "paused",
    visits: [discarded],
    commands: ["continue", "discard", "restore"],
  });

  await expect.poll(async () => (await visits()).length).toBe(1);
  const [click, change] = await (await visits())[0]!.entries();
  await expect.poll(() => click!.looksDiscarded()).toBe(true);
  expect(await click!.whatChangedList.count()).toBe(0);
  expect(await click!.discardButton.count()).toBe(0);
  expect(await change!.looksDiscarded()).toBe(false);
  expect(await change!.restoreButton.count()).toBe(0);
  await click!.restoreButton.click();
  expect(sent).toEqual([{ type: "restore", entry: entryId("interaction_2") }]);
});

it("offers a quiet Discard on a Recording Gap while the engine offers it, and strikes a discarded one through with Restore", async () => {
  const { channel, sent, tell } = scriptedChannel();
  mount(channel);
  const [click] = inventory.entries;
  const gap = (discarded: boolean): TimelineEntry => ({
    kind: "gap",
    id: entryId("gap_1"),
    timestamp: 25,
    ...(discarded ? { discarded: true } : {}),
  });
  const paused = (discarded: boolean) =>
    tell({
      phase: "paused",
      visits: [{ ...inventory, entries: [click!, gap(discarded)] }],
      commands: ["continue", "discard", "restore"],
    });

  paused(false);
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [row] = await (await visits())[0]!.gaps();
  const shown = () =>
    row!.discardButton.evaluate(async (button) => {
      await Promise.all(button.getAnimations().map(({ finished }) => finished));
      return getComputedStyle(button).opacity;
    });
  await expect.poll(shown).toBe("0");
  await userEvent.hover(document.querySelector(`[data-entry="gap_1"] p`)!);
  await expect.poll(shown).toBe("1");
  expect(await row!.looksDiscarded()).toBe(false);
  expect(await row!.restoreButton.count()).toBe(0);
  await row!.discardButton.click();
  expect(sent).toEqual([{ type: "discard", entry: entryId("gap_1") }]);

  paused(true);
  await expect.poll(() => row!.looksDiscarded()).toBe(true);
  // It still says what it says: struck through, as a step's title is.
  expect(await row!.read()).toBe(
    "Something you did here may not be recorded. If it matters, do it again."
  );
  expect(await row!.discardButton.count()).toBe(0);
  await row!.restoreButton.click();
  expect(sent).toEqual([
    { type: "discard", entry: entryId("gap_1") },
    { type: "restore", entry: entryId("gap_1") },
  ]);
});

it("offers neither Discard nor Restore on a Recording Gap when the state offers neither", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const [click] = inventory.entries;

  tell({
    phase: "recording",
    visits: [
      {
        ...inventory,
        entries: [
          click!,
          { kind: "gap", id: entryId("gap_1"), timestamp: 25 },
          { kind: "gap", id: entryId("gap_2"), timestamp: 30, discarded: true },
        ],
      },
    ],
    commands: ["stop"],
  });

  await expect.poll(async () => (await visits()).length).toBe(1);
  const [kept, discarded] = await (await visits())[0]!.gaps();
  expect(await kept!.discardButton.count()).toBe(0);
  expect(await discarded!.restoreButton.count()).toBe(0);
  expect(await discarded!.looksDiscarded()).toBe(true);
});

it("offers neither Discard nor Restore when the state offers neither", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);

  tell({ phase: "recording", visits: [inventory], commands: ["stop"] });

  await expect.poll(async () => (await visits()).length).toBe(1);
  const [click] = await (await visits())[0]!.entries();
  expect(await click!.discardButton.count()).toBe(0);
  expect(await click!.restoreButton.count()).toBe(0);
});

it("keeps showing the newest state when an older one comes late", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "recording", commands: ["stop"] }, 5);
  await expect.poll(() => recorderWindow.controls.offered()).toEqual(["Stop"]);

  tell({ phase: "notRecording", commands: ["record"] }, 3);
  // Time for the window to show it, were it to.
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(await recorderWindow.controls.offered()).toEqual(["Stop"]);
});

it("says that it wraps up, and offers nothing meanwhile", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);

  tell({ phase: "wrappingUp", then: "pause" } as Partial<RecorderState>);

  await expect
    .poll(() => recorderWindow.controls.status.textContent())
    .toBe("Wrapping up, then pausing");
  expect(await recorderWindow.controls.offered()).toEqual([]);
});

it("says where an ended recorder saved its package, and offers nothing more", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);

  tell({
    phase: "ended",
    outcome: {
      kind: "saved",
      folder: "/project/ayme/recordings/rec_1",
      steps: 1,
      recordedWithLess: 0,
      gaps: 0,
    },
  } as Partial<RecorderState>);

  await expect
    .poll(() => recorderWindow.controls.status.textContent())
    .toBe("Recording saved/project/ayme/recordings/rec_1/package.yaml");
  // What can never be pressed again is gone; the theme still switches.
  const { controls } = recorderWindow;
  expect(await controls.root.getByRole("button").count()).toBe(1);
  expect(await controls.themeSwitch.isEnabled()).toBe(true);
});

it("says how the recorder ended line by line, with no empty line for what there is nothing to say of", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const lines = () =>
    recorderWindow.controls.status.locator("p").allTextContents();
  const folder = "/project/ayme/recordings/rec_1";

  tell({ phase: "ended", outcome: { kind: "saved", folder } } as never);
  await expect
    .poll(lines)
    .toEqual(["Recording saved", `${folder}/package.yaml`]);

  tell({ phase: "ended", outcome: { kind: "empty" } });
  await expect
    .poll(lines)
    .toEqual([
      "Recording ended",
      "Nothing was recorded, so nothing was saved.",
    ]);

  tell({ phase: "ended", outcome: { kind: "failed", reason: "ENOSPC" } });
  await expect
    .poll(lines)
    .toEqual(["Recording failed", "The recording was not saved.", "ENOSPC"]);
});

it("goes on after a command the recorder could not be asked", async () => {
  const { channel, sent, tell } = scriptedChannel(() =>
    Promise.reject(new Error("The channel is closed."))
  );
  mount(channel);
  tell({ phase: "notRecording", commands: ["record"] });
  await expect
    .poll(() => recorderWindow.controls.offered())
    .toEqual(["Record"]);

  await recorderWindow.controls.recordButton.click();
  tell({ phase: "recording", commands: ["stop"] });

  await expect.poll(() => recorderWindow.controls.offered()).toEqual(["Stop"]);
  expect(sent).toEqual([{ type: "record" }]);
});

it("follows the system's scheme live, as long as no theme is chosen", async () => {
  const system = scheme(false);
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "notRecording", commands: ["record"] });
  await expect.poll(() => recorderWindow.controls.theme()).toBe("System");
  expect(isDark()).toBe(false);

  system.set(true);
  await expect.poll(isDark).toBe(true);
  system.set(false);
  await expect.poll(isDark).toBe(false);
});

it("stops following the system's scheme once it is taken out", async () => {
  const system = scheme(false);
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "notRecording", commands: ["record"] });
  await expect.poll(() => recorderWindow.controls.theme()).toBe("System");
  expect(system.followed()).toBe(true);

  for (const unmount of unmounts.splice(0)) unmount();

  expect(system.followed()).toBe(false);
});

it("follows the system's scheme when the browser lets it read no stored theme", async () => {
  const system = scheme(true);
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("Storage is blocked.");
  });
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "notRecording", commands: ["record"] });

  await expect.poll(() => recorderWindow.controls.theme()).toBe("System");
  expect(isDark()).toBe(true);
  system.set(false);
  await expect.poll(isDark).toBe(false);
});

it("takes the theme chosen with its switch, and keeps it when it opens again", async () => {
  const system = scheme(false);
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "notRecording", commands: ["record"] });

  await recorderWindow.controls.chooseTheme("Dark");
  expect(isDark()).toBe(true);
  system.set(false);
  expect(isDark()).toBe(true);
  await recorderWindow.controls.chooseTheme("Light");
  system.set(true);
  expect(isDark()).toBe(false);

  for (const unmount of unmounts.splice(0)) unmount();
  mount(scriptedChannel().channel);
  await expect.poll(() => recorderWindow.controls.theme()).toBe("Light");
  expect(isDark()).toBe(false);
});

it("tells the toolbar on the page its theme as it opens, and each one chosen", async () => {
  scheme(true);
  const { channel, tell, themes } = scriptedChannel();
  mount(channel);
  tell({ phase: "notRecording", commands: ["record"] });
  await expect.poll(() => recorderWindow.controls.theme()).toBe("System");
  // The choice, not the scheme it stands for: the page has its own.
  expect(themes).toEqual(["system"]);

  await recorderWindow.controls.chooseTheme("Dark");
  expect(themes).toEqual(["system", "light", "dark"]);

  for (const unmount of unmounts.splice(0)) unmount();
  const reloaded = scriptedChannel();
  mount(reloaded.channel);
  await expect.poll(() => reloaded.themes).toEqual(["dark"]);
});

it("names the page that is open in its title, recording or not", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  tell({ phase: "notRecording", commands: [] });
  await expect.poll(() => document.title).toBe("ayme capture");

  // Before Record: no Visit yet, and the page is named all the same.
  tell({
    phase: "notRecording",
    commands: ["record"],
    url: "http://shop.test/login",
  });
  await expect
    .poll(() => document.title)
    .toBe("ayme capture - http://shop.test/login");
  // While paused, the page goes on to another that no Visit records.
  tell({
    phase: "paused",
    visits: [login],
    commands: ["continue"],
    url: "http://shop.test/inventory",
  });
  await expect
    .poll(() => document.title)
    .toBe("ayme capture - http://shop.test/inventory");
});

it("leaves nothing of its stylesheet in the document once it is taken out", async () => {
  const before = document.head.innerHTML;
  const root = document.createElement("div");
  document.body.append(root);
  const { channel, tell } = scriptedChannel();
  const unmount = mountWindow(root, channel);
  tell({ phase: "notRecording", commands: ["record"] });
  await expect
    .poll(() => recorderWindow.controls.offered())
    .toEqual(["Record"]);

  unmount();
  root.remove();

  expect(document.head.innerHTML).toBe(before);
  expect(await recorderWindow.controls.recordButton.count()).toBe(0);
});

it("opens its channel on the server that serves it, at /channel", () => {
  expect(channelUrl({ host: "127.0.0.1:53124" })).toBe(
    "ws://127.0.0.1:53124/channel"
  );
});

it("says how to start only while Record can be pressed", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const empty = recorderWindow.timeline.empty;

  tell({ phase: "notRecording", commands: ["record"] });
  await expect
    .poll(() => empty.textContent())
    .toBe("No interactions recorded yet. Press Record, then use the page.");

  tell({ phase: "recording", commands: ["stop"] });
  await expect
    .poll(() => empty.textContent())
    .toBe("No interactions recorded yet.");
});

it("keeps the keyboard's focus on an entry's button as Discard becomes Restore", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const paused = (discarded: boolean) =>
    tell({
      phase: "paused",
      visits: [
        {
          ...inventory,
          entries: [
            {
              ...inventory.entries[0]!,
              ...(discarded ? { discarded: true } : {}),
            },
          ],
        },
      ],
      commands: ["continue", "discard", "restore"],
    });
  paused(false);
  await expect.poll(async () => (await visits()).length).toBe(1);
  const [click] = await (await visits())[0]!.entries();
  await click!.discardButton.focus();

  paused(true);

  await expect.poll(() => click!.restoreButton.count()).toBe(1);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Restore");
});

it("reads on its main button what pressing it does, shortened to Continue where the window is narrow", async () => {
  const width = innerWidth;
  const height = innerHeight;
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const { recordButton, stopButton, continueButton } = recorderWindow.controls;
  const seen = (button: typeof stopButton) =>
    button.evaluate((shown) => (shown as HTMLElement).innerText.trim());
  try {
    await browserPage.viewport(800, height);
    tell({ phase: "notRecording", commands: ["record"] });
    await expect.poll(() => seen(recordButton)).toBe("Record");
    tell({ phase: "recording", commands: ["stop"] });
    await expect.poll(() => seen(stopButton)).toBe("Stop");
    tell({ phase: "paused", commands: ["continue"] });
    await expect.poll(() => seen(continueButton)).toBe("Continue recording");

    await browserPage.viewport(360, height);
    await expect.poll(() => seen(continueButton)).toBe("Continue");
  } finally {
    await browserPage.viewport(width, height);
  }
});

it("draws no line under a page's address while nothing follows it", async () => {
  const { channel, tell } = scriptedChannel();
  mount(channel);
  const visit = { cause: "record", url: "http://localhost/", entries: [] };

  tell({ phase: "recording", commands: ["stop"], visits: [visit] } as never);

  await expect
    .poll(() => recorderWindow.timeline.visitSections.count())
    .toBe(1);
  expect(await recorderWindow.timeline.lines.count()).toBe(0);
});

it("fits a narrow window, with why the recorder failed to be read in full", async () => {
  const width = innerWidth;
  const height = innerHeight;
  await browserPage.viewport(360, height);
  try {
    const { channel, tell } = scriptedChannel();
    mount(channel);
    const overflow = () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth;

    tell({ phase: "paused", commands: ["continue", "clear", "finish"] });
    await expect
      .poll(() => recorderWindow.controls.offered())
      .toEqual(["Continue recording", "Clear", "Finish"]);
    expect(overflow()).toBe(0);

    const reason = `write '/project/${"recordings".repeat(12)}/trace.zip'`;
    tell({ phase: "ended", outcome: { kind: "failed", reason } });
    const status = recorderWindow.controls.status;
    await expect.poll(() => status.textContent()).toContain(reason);
    expect(overflow()).toBe(0);
    expect(
      await status.evaluate(({ scrollWidth, clientWidth }) => ({
        cut: scrollWidth > clientWidth,
      }))
    ).toEqual({ cut: false });

    // One that runs on and on scrolls, and leaves the recording its room.
    tell({
      phase: "ended",
      outcome: { kind: "failed", reason: "no space left. ".repeat(80) },
    });
    await expect
      .poll(() =>
        status.evaluate((shown) => shown.scrollHeight > shown.clientHeight)
      )
      .toBe(true);
    const bar = (await recorderWindow.controls.root.boundingBox())!;
    expect(bar.height).toBeLessThan(height / 3);
  } finally {
    await browserPage.viewport(width, height);
  }
});

/** Has the browser play every animation, or the few it does for a person who
 * asks for less motion, as these tests' browser is asked to. */
const reducedMotion = (value: "reduce" | "no-preference") =>
  cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });

/** What eases from now on, as "entry: property", for the timeline's rows. */
function easedRows() {
  const eased: string[] = [];
  const note = (event: TransitionEvent) => {
    const row = event.target as Element;
    const entry = row.querySelector("[data-entry]")?.getAttribute("data-entry");
    if (entry) eased.push(`${entry}: ${event.propertyName}`);
  };
  document.addEventListener("transitionrun", note);
  unmounts.push(() => document.removeEventListener("transitionrun", note));
  return eased;
}

it.each([
  ["no-preference", ["interaction_3: opacity", "interaction_3: translate"]],
  ["reduce", ["interaction_3: opacity"]],
] as const)(
  "eases in only a step that arrives while the person watches, with motion %s",
  async (motion, expected) => {
    await reducedMotion(motion);
    try {
      const { channel, tell } = scriptedChannel();
      mount(channel);
      const eased = easedRows();
      const record = (count: number, changed = true) =>
        tell({
          phase: "recording",
          visits: [clicks(count, changed)],
          commands: [],
        });
      record(2);
      await expect.poll(async () => (await visits()).length).toBe(1);
      await wait(100);
      expect(eased).toEqual([]);

      record(3, false);
      await expect.poll(() => eased.toSorted()).toEqual(expected);
      // What it changed comes later, and the row does not come in again.
      record(3);
      await wait(100);
      expect(eased).toHaveLength(expected.length);
    } finally {
      await reducedMotion("reduce");
    }
  }
);
