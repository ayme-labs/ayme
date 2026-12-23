import { useState, type CSSProperties } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import {
  aChildRun,
  anInteraction,
  anItem,
  aRun,
} from "../../../testing/runs/runs";
import { RunsRegion } from "../../panel/view";
import { renderPart } from "../../../testing/renderPart";
import { RunsView, type FoldedRead } from "../../../testing";
import type { Run, RunFocus } from "../domain/run";
import { Runs, type RunsProps } from "./Runs";

// Component tests: Runs with fixture runs, driven through its page object
// on playwright-lite. Each checks what Runs shows and which callback it
// calls, with which arguments.

const runsView = new RunsView(
  createPage().getByRole("region", { name: "Runs" })
);
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

const fillText = anInteraction({
  operation: "fill",
  locator: "getByRole('textbox', { name: 'New item' })",
  value: "Milk",
});
const clickAdd = anInteraction({
  locator: "getByRole('button', { name: 'Add item' })",
  member: "ListPage.addItemButton",
});

const addMilk = aRun({
  id: "1",
  arguments: { text: "Milk" },
  durationMs: 320,
  interactions: [fillText, clickAdd],
});
const archiveGone = aRun({
  toolName: "ListItem.archive",
  className: "ListItem",
  item: anItem("ListPage.items[0]", { id: "po3", ref: "e3", label: "Milk" }),
  arguments: { id: "po3", args: {} },
  status: "failed",
  error: 'Ref "e3" does not match a present instance.',
});

/**
 * Renders Runs in its region, keeping open and scope in state the way the
 * panel does. Returns its callbacks and a way to focus a run.
 */
function renderRuns(props: Partial<RunsProps> = {}, width?: number) {
  const callbacks = {
    onAllRunsChange: vi.fn(),
    onOpenChange: vi.fn(),
    onClear: vi.fn(),
    onHover: vi.fn(),
  };
  let focusRun: (runId: string) => void = () => {};
  let showRuns: (runs: readonly Run[]) => void = () => {};
  function Harness() {
    const [runs, setRuns] = useState(props.runs ?? [archiveGone, addMilk]);
    showRuns = setRuns;
    const [open, setOpen] = useState(true);
    const [allRuns, setAllRuns] = useState(false);
    const [focus, setFocus] = useState<RunFocus>();
    focusRun = (runId) => setFocus({ runId, at: Date.now() });
    return (
      <div
        className="flex h-150 w-(--width) flex-col"
        style={
          {
            "--width": width === undefined ? "auto" : `${width}px`,
          } as CSSProperties
        }
      >
        <RunsRegion collapsed={!open}>
          <Runs
            scopeLabel="This object"
            allRuns={allRuns}
            open={open}
            focus={focus}
            {...callbacks}
            canHighlight={() => true}
            onAllRunsChange={(all) => {
              callbacks.onAllRunsChange(all);
              setAllRuns(all);
            }}
            onOpenChange={(next) => {
              callbacks.onOpenChange(next);
              setOpen(next);
            }}
            {...props}
            runs={runs}
          />
        </RunsRegion>
      </div>
    );
  }
  unmounts.push(renderPart(<Harness />));
  return {
    ...callbacks,
    focusRun: (runId: string) => focusRun(runId),
    showRuns: (runs: readonly Run[]) => showRuns(runs),
  };
}

function fadesIn(row: typeof runsView.runs) {
  return row.evaluate((item) =>
    getComputedStyle(item).transitionProperty.includes("opacity")
  );
}

describe("Runs", () => {
  it("keeps a run's tool name and time whole at Runs' narrowest width", async () => {
    renderRuns({ runs: [aRun({ toolName: "snapshot", durationMs: 25 })] }, 240);

    await expect.poll(() => runsView.runs.count()).toBe(1);
    const cut = await runsView.run(0).toggle.evaluate((toggle) => {
      const edge = toggle.getBoundingClientRect().right;
      return [...toggle.querySelectorAll("span")]
        .filter((span) => span.textContent)
        .filter(
          (span) =>
            span.scrollWidth > span.clientWidth ||
            span.getBoundingClientRect().right > edge
        )
        .map((span) => span.textContent);
    });
    expect(cut).toEqual([]);
  });

  it("folds an agent's consecutive reads into one row that says how many there were, between its calls, and opens to show each read", async () => {
    const read = (id: string) =>
      aRun({ id, toolName: "page_objects", by: "ayme-command" });
    renderRuns({
      runs: [
        read("6"),
        read("5"),
        aRun({ id: "4", by: "ayme-command" }),
        read("3"),
        read("2"),
        read("1"),
      ],
    });

    await expect.poll(() => runsView.runs.count()).toBe(3);
    expect(await runsView.header.textContent()).toBe("Runs · 6");
    const fold = runsView.run(2);
    expect(await fold.toggle.textContent()).toContain("3 reads");
    expect(await fold.caller()).toEqual({ text: "ayme-command" });
    expect(await fold.reads.count()).toBe(0);

    await fold.toggle.click();

    await expect.poll(() => fold.reads.count()).toBe(3);
    expect(
      await fold.reads.evaluateAll((reads) =>
        reads.map((read) => read.getAttribute("data-run-id"))
      )
    ).toEqual(["3", "2", "1"]);
    expect(await fold.read(0).resultToggle.count()).toBe(0);
    expect(await runsView.run(0).reads.count()).toBe(0);
  });

  it("keeps an opened fold of reads open as a newer read joins it, and marks one from before the page loaded", async () => {
    const read = (id: string) =>
      aRun({
        id,
        toolName: "page_objects",
        by: "ayme-command",
        earlierDocument: true,
      });
    const { showRuns } = renderRuns({
      runs: [read("3"), read("2"), read("1")],
    });
    const fold = runsView.run(0);
    await fold.toggle.click();
    await expect.poll(() => fold.reads.count()).toBe(3);
    expect(await fold.earlierPage.count()).toBe(1);

    showRuns([read("4"), read("3"), read("2"), read("1")]);

    await expect.poll(() => fold.reads.count()).toBe(4);
  });

  it("opens the fold that takes in a read whose Result is open, which stays open", async () => {
    const read = (id: string) =>
      aRun({
        id,
        toolName: "page_objects",
        by: "ayme-command",
        result: '"ListPage po1"',
      });
    const call = aRun({ id: "1", by: "ayme-command" });
    const { showRuns } = renderRuns({ runs: [read("2"), call] });
    await runsView.run(0).resultToggle.click();
    await expect.poll(() => runsView.run(0).result.count()).toBe(1);

    showRuns([read("3"), read("2"), call]);

    const fold = runsView.run(0);
    await expect.poll(() => fold.reads.count()).toBe(2);
    expect(
      await fold.reads
        .nth(1)
        .getByRole("figure", { name: "Result" })
        .textContent()
    ).toBe('"ListPage po1"');
  });

  it("keeps focus on a lone read's control as newer reads fold it, or else on the fold", async () => {
    const read = (id: string) =>
      aRun({
        id,
        toolName: "page_objects",
        by: "ayme-command",
        result: '"ListPage po1"',
      });
    const call = aRun({ id: "1", by: "ayme-command" });
    const hasFocus = (element: Element) =>
      (element.getRootNode() as Document).activeElement === element;
    const { showRuns } = renderRuns({ runs: [read("2"), call] });
    await runsView.run(0).toggle.focus();

    showRuns([read("4"), read("3"), read("2"), call]);

    const fold = runsView.run(0);
    await expect.poll(() => fold.toggle.textContent()).toContain("3 reads");
    expect(await fold.toggle.evaluate(hasFocus)).toBe(true);

    showRuns([read("5"), call, read("4"), read("3"), read("2")]);
    await runsView.run(0).resultToggle.click();

    showRuns([read("6"), read("5"), call, read("4"), read("3"), read("2")]);

    const resultToggle = runsView.run(0).read(1).resultToggle;
    await expect.poll(() => resultToggle.evaluate(hasFocus)).toBe(true);
  });

  it("hands a fold's focus to its oldest read when a failed read breaks the fold up", async () => {
    const read = (id: string, status: Run["status"]) =>
      aRun({ id, toolName: "page_objects", by: "ayme-command", status });
    const hasFocus = (element: Element) =>
      (element.getRootNode() as Document).activeElement === element;
    const { showRuns } = renderRuns({
      runs: [read("2", "running"), read("1", "succeeded")],
    });
    await runsView.run(0).toggle.focus();

    showRuns([read("2", "failed"), read("1", "succeeded")]);

    await expect.poll(() => runsView.runs.count()).toBe(2);
    await expect
      .poll(() => runsView.run(1).toggle.evaluate(hasFocus))
      .toBe(true);
  });

  it("lets focus go when the fold that has it leaves Runs", async () => {
    const read = (id: string) =>
      aRun({ id, toolName: "page_objects", by: "ayme-command" });
    const { showRuns } = renderRuns({ runs: [read("2"), read("1")] });
    await runsView.run(0).toggle.focus();

    showRuns([]);

    await expect.poll(() => runsView.header.textContent()).toBe("Runs · 0");
  });

  it("slides in a fold of reads that forms while Runs shows, but not one that was there as it opened", async () => {
    const read = (id: string, startedAt = 0) =>
      aRun({ id, toolName: "page_objects", by: "ayme-command", startedAt });
    const older = [aRun({ id: "3", by: "ayme-command" }), read("2"), read("1")];
    const { showRuns } = renderRuns({ runs: older });

    showRuns([read("5", Date.now() + 1), read("4", Date.now() + 1), ...older]);

    await expect.poll(() => runsView.runs.count()).toBe(3);
    expect(await fadesIn(runsView.run(0).root)).toBe(true);
    expect(await fadesIn(runsView.run(2).root)).toBe(false);
    expect(await runsView.run(0).earlierPage.count()).toBe(0);
  });

  it("lists the runs, newest first", async () => {
    renderRuns();

    await expect.poll(() => runsView.runs.count()).toBe(2);
    expect(await runsView.header.textContent()).toBe("Runs · 2");
    expect(await runsView.run(0).root.getAttribute("aria-label")).toBe(
      "ListItem.archive"
    );
  });

  it("marks each run with its Caller: an icon for ayme's own, the name for any other", async () => {
    renderRuns({
      runs: [
        aRun({ by: "inspector" }),
        aRun({ by: "app" }),
        aRun({ by: "webmcp" }),
        aRun({ by: "support-assistant" }),
      ],
    });

    await expect.poll(() => runsView.runs.count()).toBe(4);
    const callers = [];
    for (let index = 0; index < 4; index++)
      callers.push(await runsView.run(index).caller());
    expect(callers).toEqual([
      { icon: "Run by you from the Inspector" },
      { icon: "Run by the app" },
      { icon: "Run by an agent through WebMCP" },
      { text: "support-assistant" },
    ]);
  });

  it("follows a running run as it ends", async () => {
    const running = aRun({ id: "7", by: "webmcp", status: "running" });
    const { showRuns } = renderRuns({ runs: [running] });
    const run = runsView.run(0);
    await expect.poll(() => run.status()).toBe("Running");
    expect(await run.root.textContent()).toContain("Running…");

    showRuns([
      { ...running, status: "succeeded", durationMs: 42, result: "true" },
    ]);

    await expect.poll(() => run.status()).toBe("Succeeded");
    expect(await run.root.textContent()).toContain("42 ms");
    expect(await run.resultText()).toBe("true");
  });

  it("shows a run of a second or more in seconds", async () => {
    renderRuns({ runs: [aRun({ durationMs: 15204 })] });
    const run = runsView.run(0);

    await expect.poll(() => run.status()).toBe("Succeeded");
    expect(await run.card.textContent()).toContain("15.2 s · ");
    expect(await run.card.textContent()).not.toContain("15204");
  });

  it("shows only the time a run started when a reload cut it short", async () => {
    const reloaded = aRun({
      status: "failed",
      error: "The page reloaded before the run returned.",
      // Local time, as Runs shows it.
      startedAt: new Date(2026, 9, 23, 9, 5, 3).getTime(),
    });
    delete reloaded.durationMs;
    renderRuns({ runs: [reloaded] });
    const run = runsView.run(0);

    await expect.poll(() => run.status()).toBe("Failed");
    // Hours in two digits, with or without the locale's AM or PM.
    expect(await run.toggle.textContent()).toMatch(
      /^ListPage\.addItem09:05:03(\s[AP]M)?$/
    );
  });

  it("names a run's tool and its item in full on hover", async () => {
    renderRuns();
    const archive = runsView.latest("ListItem.archive");

    await expect
      .poll(() =>
        archive.card.getByTitle("ListItem.archive", { exact: true }).count()
      )
      .toBe(1);
    expect(
      await archive.card.getByTitle("items[0]", { exact: true }).count()
    ).toBe(1);
  });

  it("names an Interaction's member in full on hover, with its locator", async () => {
    renderRuns();
    const target = runsView.latest("ListPage.addItem").interactionTarget(1);

    await expect
      .poll(() => target.getAttribute("title"))
      .toBe(
        "ListPage.addItemButton: getByRole('button', { name: 'Add item' }). Hover to highlight it on the page."
      );
    expect(await target.textContent()).toBe("ListPage.addItemButton");
  });

  it("names an Interaction's target by its member's whole name", async () => {
    renderRuns();
    const run = runsView.latest("ListPage.addItem");

    await expect
      .poll(() =>
        run.interactions
          .getByRole("button", { name: "ListPage.addItemButton", exact: true })
          .count()
      )
      .toBe(1);
    expect(
      await run.interactions
        .getByRole("button", {
          name: "getByRole('textbox', { name: 'New item' })",
          exact: true,
        })
        .count()
    ).toBe(1);
  });

  it("marks the runs from before the page last loaded as earlier page rows", async () => {
    renderRuns({
      runs: [
        aRun({ by: "inspector" }),
        aRun({ by: "webmcp", earlierDocument: true }),
      ],
    });

    await expect.poll(() => runsView.runs.count()).toBe(2);
    expect(await runsView.run(0).earlierPage.count()).toBe(0);
    expect(await runsView.run(1).earlierPage.count()).toBe(1);
    expect(await runsView.run(1).caller()).toEqual({
      icon: "Run by an agent through WebMCP",
    });
  });

  it("shows each run's Interactions, by member where it's known", async () => {
    renderRuns();
    const run = runsView.latest("ListPage.addItem");

    await expect.poll(() => run.status()).toBe("Succeeded");
    expect(await run.interactionList()).toEqual([
      {
        operation: "fill",
        target: "getByRole('textbox', { name: 'New item' })",
        value: '"Milk"',
      },
      { operation: "click", target: "ListPage.addItemButton" },
    ]);
  });

  it("nests the runs a run started under it, each with its own Interactions", async () => {
    renderRuns({
      runs: [
        aRun({
          toolName: "save_draft",
          by: "webmcp",
          status: "running",
          children: [
            aChildRun({ interactions: [fillText, clickAdd] }),
            aChildRun({
              toolName: "ListItem.archive",
              status: "failed",
              error: "No such item.",
            }),
          ],
        }),
      ],
    });
    const parent = runsView.latest("save_draft");

    await expect.poll(() => runsView.runs.count()).toBe(1);
    expect(await runsView.header.textContent()).toBe("Runs · 1");
    expect(await parent.status()).toBe("Running");
    expect(await parent.interactions.count()).toBe(0);
    expect(await parent.childTools()).toEqual([
      "ListPage.addItem",
      "ListItem.archive",
    ]);
    const addItem = parent.child("ListPage.addItem");
    expect(await addItem.status()).toBe("Succeeded");
    // A child run names no Caller: its parent's started it.
    expect(await addItem.card.getByTitle(/^Run by /).count()).toBe(0);
    expect(await addItem.interactionList()).toEqual([
      {
        operation: "fill",
        target: "getByRole('textbox', { name: 'New item' })",
        value: '"Milk"',
      },
      { operation: "click", target: "ListPage.addItemButton" },
    ]);
    const archive = parent.child("ListItem.archive");
    expect(await archive.status()).toBe("Failed");
    expect(await archive.error.textContent()).toBe("No such item.");
    expect(await archive.interactions.count()).toBe(0);
  });

  it("hides the runs a run started while it's collapsed", async () => {
    renderRuns({
      runs: [aRun({ toolName: "save_draft", children: [aChildRun()] })],
    });
    const parent = runsView.latest("save_draft");
    await expect.poll(() => parent.childRuns.count()).toBe(1);

    await parent.toggle.click();

    await expect.poll(() => parent.childRuns.count()).toBe(0);
  });

  it("shows a failed run's error", async () => {
    renderRuns();
    const run = runsView.latest("ListItem.archive");

    await expect.poll(() => run.status()).toBe("Failed");
    expect(await run.error.textContent()).toBe(
      'Ref "e3" does not match a present instance.'
    );
  });

  it("shows beside a failed run's error the error its action failed with, when its Caller was told another", async () => {
    renderRuns({
      runs: [
        aRun({
          toolName: "SignInPage.submit",
          status: "failed",
          error: "The page started loading.",
          cause: "Execution context was destroyed.",
        }),
      ],
    });
    const run = runsView.latest("SignInPage.submit");

    await expect.poll(() => run.status()).toBe("Failed");
    expect(await run.cause.textContent()).toBe(
      "Its action failed with: Execution context was destroyed."
    );
  });

  it("shows a failed run's error and the error its action failed with as Playwright wrote them, a line each", async () => {
    const callLog =
      'Call log:\n  - navigating to "/shop.html", waiting until "load"';
    renderRuns({
      runs: [
        aRun({
          toolName: "ListPage.openShop",
          status: "failed",
          error: `page.goto: Cannot navigate to invalid URL\n${callLog}`,
          cause: `page.goto: net::ERR_ABORTED\n${callLog}`,
        }),
      ],
    });
    const run = runsView.latest("ListPage.openShop");
    await expect.poll(() => run.status()).toBe("Failed");

    // What shows, not what the element holds: innerText follows the CSS
    // that would otherwise join the lines into one.
    expect(await run.error.evaluate((p) => (p as HTMLElement).innerText)).toBe(
      `page.goto: Cannot navigate to invalid URL\n${callLog}`
    );
    expect(await run.cause.evaluate((p) => (p as HTMLElement).innerText)).toBe(
      `Its action failed with: page.goto: net::ERR_ABORTED\n${callLog}`
    );
  });

  it("shows ayme's note under a failed run's error, as a note of its own, and none under a run without one", async () => {
    const note =
      "ayme does not apply your Playwright config's baseURL to a browser it attaches to. Use a full URL, or start the Session with ayme open.";
    renderRuns({
      runs: [
        archiveGone,
        aRun({
          id: "2",
          toolName: "ListPage.openShop",
          status: "failed",
          error: "page.goto: Cannot navigate to invalid URL",
          note,
        }),
      ],
    });
    const run = runsView.latest("ListPage.openShop");
    await expect.poll(() => run.status()).toBe("Failed");

    expect(await run.note.textContent()).toBe(note);
    expect(await run.error.textContent()).toBe(
      "page.goto: Cannot navigate to invalid URL"
    );
    expect(await runsView.latest("ListItem.archive").note.count()).toBe(0);
  });

  it("highlights an Interaction's element while it's hovered", async () => {
    const { onHover } = renderRuns();

    await runsView.latest("ListPage.addItem").interactionTarget(1).hover();

    await expect
      .poll(() => onHover)
      .toHaveBeenCalledWith({ path: "ListPage.addItemButton" });
  });

  it("marks an Interaction whose element was gone when the run ended", async () => {
    const { onHover } = renderRuns();
    const target = runsView.latest("ListPage.addItem").interactionTarget(0);

    await target.hover();

    await expect
      .poll(() => target.getAttribute("title"))
      .toMatch(/^Not available to highlight/);
    expect(onHover).not.toHaveBeenCalled();
  });

  it("switches from the selection's runs to all runs", async () => {
    const { onAllRunsChange } = renderRuns();

    expect(await runsView.selectionScope.textContent()).toBe("This object");
    expect(await runsView.selectionScope.getAttribute("aria-checked")).toBe(
      "true"
    );
    await runsView.showAll();

    expect(onAllRunsChange).toHaveBeenCalledExactlyOnceWith(true);
    await expect
      .poll(() => runsView.allScope.getAttribute("aria-checked"))
      .toBe("true");

    await runsView.showSelection();

    expect(onAllRunsChange).toHaveBeenLastCalledWith(false);
  });

  it("collapses to its header", async () => {
    const { onOpenChange } = renderRuns();

    await runsView.header.click();

    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    await expect.poll(() => runsView.timeline.count()).toBe(0);
    expect(await runsView.scope.count()).toBe(0);
    expect((await runsView.root.boundingBox())?.height).toBe(38);
  });

  it("is cleared", async () => {
    const { onClear } = renderRuns();

    await runsView.clear();

    expect(onClear).toHaveBeenCalledOnce();
  });

  it("says when the selection has no runs", async () => {
    renderRuns({ runs: [] });

    await expect
      .poll(() => runsView.empty.textContent())
      .toBe("No runs for this selection yet. Switch to All to see every run.");
  });

  it("says no run has happened yet, with nothing selected to narrow to", async () => {
    renderRuns({ runs: [], scopeLabel: "This page" });

    await expect
      .poll(() => runsView.empty.textContent())
      .toBe("No runs yet. Runs from this panel and from agents show here.");
  });

  it("fades in a run that starts while it shows, not the runs it opened with", async () => {
    const opened = aRun({
      id: "1",
      toolName: "save_draft",
      children: [aChildRun()],
    });
    const { showRuns } = renderRuns({ runs: [opened] });
    await expect.poll(() => runsView.runs.count()).toBe(1);

    showRuns([aRun({ id: "2", startedAt: Date.now() + 60_000 }), opened]);

    await expect.poll(() => runsView.runs.count()).toBe(2);
    expect(await fadesIn(runsView.run(0).root)).toBe(true);
    expect(await fadesIn(runsView.run(1).root)).toBe(false);
    expect(await fadesIn(runsView.run(1).childRuns.first())).toBe(false);
  });

  it("doesn't fade in a run that started the moment it opened", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_000_000);
    const { showRuns } = renderRuns({ runs: [] });
    vi.useRealTimers();

    showRuns([aRun({ startedAt: 1_000_000 })]);

    await expect.poll(() => runsView.runs.count()).toBe(1);
    expect(await fadesIn(runsView.run(0).root)).toBe(false);
  });

  it("doesn't fade in a run that started while it was closed", async () => {
    const { showRuns } = renderRuns({ runs: [addMilk] });
    await runsView.header.click();
    await expect.poll(() => runsView.timeline.count()).toBe(0);
    showRuns([aRun({ id: "2", startedAt: Date.now() }), addMilk]);

    await runsView.header.click();

    await expect.poll(() => runsView.runs.count()).toBe(2);
    expect(await fadesIn(runsView.run(0).root)).toBe(false);
  });

  it("expands a run it's asked to show", async () => {
    const { focusRun } = renderRuns();
    const run = runsView.latest("ListPage.addItem");
    await run.toggle.click();
    await expect.poll(() => run.interactions.count()).toBe(0);

    focusRun("1");

    await expect.poll(() => run.interactions.count()).toBe(2);
  });

  it("flashes a run it's asked to show, for a moment each time", async () => {
    const { focusRun } = renderRuns();
    const run = runsView.latest("ListPage.addItem");

    focusRun("1");
    await expect.poll(() => run.flashing()).toBe(true);
    await expect.poll(() => run.flashing(), { timeout: 4000 }).toBe(false);
    focusRun("1");

    await expect.poll(() => run.flashing()).toBe(true);
  });
});

describe("a run's result", () => {
  beforeEach(() => {
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts collapsed, then shows as formatted JSON", async () => {
    const result = JSON.stringify({ added: "Milk", total: 2 }, null, 2);
    renderRuns({ runs: [aRun({ result })] });
    const run = runsView.run(0);

    await expect
      .poll(() => run.resultToggle.getAttribute("aria-expanded"))
      .toBe("false");
    expect(await run.result.count()).toBe(0);
    expect(await run.root.textContent()).not.toContain("total");

    await run.resultToggle.click();

    await expect.poll(() => run.result.textContent()).toBe(result);
  });

  it("copies the whole result, which scrolls rather than growing the run", async () => {
    const result = JSON.stringify(
      Array.from({ length: 200 }, (_, index) => ({ index })),
      null,
      2
    );
    renderRuns({ runs: [aRun({ result })] });
    const run = runsView.run(0);
    await run.resultToggle.click();

    const pre = run.result.locator("pre");
    expect(
      await pre.evaluate(
        (element) => element.scrollHeight > element.clientHeight
      )
    ).toBe(true);
    expect((await run.result.boundingBox())!.height).toBeLessThan(300);

    await run.copyResultButton.click();

    await expect
      .poll(() => navigator.clipboard.writeText)
      .toHaveBeenCalledExactlyOnceWith(result);
  });

  it("shows a multi-line string as its lines, but copies the JSON", async () => {
    const result = JSON.stringify({ structure: "- e5:\n  - main" }, null, 2);
    renderRuns({ runs: [aRun({ result })] });
    const run = runsView.run(0);
    await run.resultToggle.click();

    await expect
      .poll(() => run.result.textContent())
      .toBe('{\n  "structure":\n    - e5:\n      - main\n}');

    await run.copyResultButton.click();

    await expect
      .poll(() => navigator.clipboard.writeText)
      .toHaveBeenCalledExactlyOnceWith(result);
  });

  it("of each read in an open fold opens and copies on the read's own line, once the read ends", async () => {
    const read = (id: string, fields: Partial<Run>) =>
      aRun({ id, toolName: "page_objects", by: "ayme-command", ...fields });
    renderRuns({
      runs: [
        read("3", { status: "running", result: '"Partial"' }),
        read("2", { result: '"Second"' }),
        read("1", { result: '"First"' }),
      ],
    });
    const fold = runsView.run(0);
    await fold.toggle.click();
    await expect.poll(() => fold.reads.count()).toBe(3);
    expect(await fold.read(0).resultToggle.count()).toBe(0);
    expect(await fold.read(0).root.textContent()).toBe("Running…");

    await fold.read(2).resultToggle.click();

    await expect.poll(() => fold.read(2).result.textContent()).toBe('"First"');
    expect(await fold.read(1).result.count()).toBe(0);

    await fold.read(1).copyResultButton.click();

    await expect
      .poll(() => navigator.clipboard.writeText)
      .toHaveBeenCalledExactlyOnceWith('"Second"');
    const copied = fold
      .read(1)
      .root.getByRole("button", { name: "Copied", exact: true });
    await expect.poll(() => copied.count()).toBe(1);
    expect(await fold.read(2).copyResultButton.count()).toBe(1);
  });

  it("of each read in an open fold is described by the read's time, which tells the lines apart", async () => {
    const read = (id: string, startedAt: number) =>
      aRun({
        id,
        toolName: "page_objects",
        by: "ayme-command",
        startedAt,
        result: '"Tree"',
      });
    renderRuns({ runs: [read("2", 2000), read("1", 1000)] });
    const fold = runsView.run(0);
    await fold.toggle.click();
    await expect.poll(() => fold.reads.count()).toBe(2);
    // What a screen reader says after a control's name: the text it points at.
    const description = (control: FoldedRead["resultToggle"]) =>
      control.evaluate((button) => {
        const root = button.getRootNode() as Document | ShadowRoot;
        return (button.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .map((id) => root.getElementById(id)?.textContent)
          .join(" ");
      });

    const time = (index: number) =>
      fold
        .read(index)
        .root.getByText(/\d\d:\d\d/)
        .textContent();
    const times = [await time(0), await time(1)];

    expect(times[0]).not.toBe(times[1]);
    expect(await description(fold.read(0).resultToggle)).toBe(times[0]);
    expect(await description(fold.read(0).copyResultButton)).toBe(times[0]);
    expect(await description(fold.read(1).resultToggle)).toBe(times[1]);
  });

  it("is copied while collapsed", async () => {
    renderRuns({ runs: [aRun({ result: '"Milk"' })] });

    await runsView.run(0).copyResultButton.click();

    await expect
      .poll(() => navigator.clipboard.writeText)
      .toHaveBeenCalledExactlyOnceWith('"Milk"');
  });

  it("says it copied, for a moment", async () => {
    renderRuns({ runs: [aRun({ result: '"Milk"' })] });
    const run = runsView.run(0);
    const copied = run.card.getByRole("button", {
      name: "Copied",
      exact: true,
    });

    await run.copyResultButton.click();

    await expect.poll(() => copied.count()).toBe(1);
    await expect.poll(() => copied.count(), { timeout: 3000 }).toBe(0);
    expect(await run.copyResultButton.count()).toBe(1);
  });

  it("says nothing when the page denies the clipboard, and copies on the next press", async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(
      new Error("Denied.")
    );
    renderRuns({ runs: [aRun({ result: '"Milk"' })] });
    const run = runsView.run(0);
    const copied = run.card.getByRole("button", {
      name: "Copied",
      exact: true,
    });

    await run.copyResultButton.click();
    await expect
      .poll(() => navigator.clipboard.writeText)
      .toHaveBeenCalledOnce();
    // The denial settles, and React renders what it set, before the label is read.
    await vi
      .mocked(navigator.clipboard.writeText)
      .mock.results[0]!.value.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await copied.count()).toBe(0);

    await run.copyResultButton.click();

    await expect
      .poll(() => navigator.clipboard.writeText)
      .toHaveBeenCalledTimes(2);
    await expect.poll(() => copied.count()).toBe(1);
  });

  it("tells assistive technology it copied", async () => {
    renderRuns({ runs: [aRun({ result: '"Milk"' })] });
    const run = runsView.run(0);
    expect(await run.card.getByRole("status").textContent()).toBe("");

    await run.copyResultButton.click();

    await expect
      .poll(() => run.card.getByRole("status").textContent())
      .toBe("Copied");
  });

  it("says it copied only on the run it copied, when another has the same result", async () => {
    renderRuns({
      runs: [
        aRun({ id: "2", result: '"Milk"' }),
        aRun({ id: "1", result: '"Milk"' }),
      ],
    });

    await runsView.run(0).copyResultButton.click();

    await expect
      .poll(() => runsView.run(0).card.getByRole("status").textContent())
      .toBe("Copied");
    expect(await runsView.run(1).card.getByRole("status").textContent()).toBe(
      ""
    );
    expect(await runsView.run(1).copyResultButton.count()).toBe(1);
  });

  it("stays put on a page that offers no clipboard", async () => {
    // A page served over plain http from another machine has none.
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    const errors: unknown[] = [];
    const recordError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener("error", recordError);
    try {
      renderRuns({ runs: [aRun({ result: '"Milk"' })] });
      const run = runsView.run(0);

      await run.copyResultButton.click();

      expect(errors).toEqual([]);
      expect(await run.copyResultButton.count()).toBe(1);
    } finally {
      window.removeEventListener("error", recordError);
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("isn't there when the tool returned undefined", async () => {
    renderRuns({ runs: [aRun({ durationMs: 320 })] });
    const run = runsView.run(0);

    await expect.poll(() => run.status()).toBe("Succeeded");
    expect(await run.resultToggle.count()).toBe(0);
    expect(await run.copyResultButton.count()).toBe(0);
    expect(await run.root.textContent()).toContain("320 ms");
    expect(await run.root.textContent()).not.toContain("Result");
  });

  it("is there for null, false, 0, the empty string and empty objects and arrays", async () => {
    const results = ["null", "false", "0", '""', "{}", "[]"];
    renderRuns({
      runs: results.map((result) => aRun({ result })),
    });

    await expect.poll(() => runsView.runs.count()).toBe(results.length);
    for (const [index, result] of results.entries()) {
      const run = runsView.run(index);
      expect(await run.resultText()).toBe(result);
      await run.copyResultButton.click();
      expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(result);
    }
  });

  it("isn't there for a running or failed run, which keeps its error", async () => {
    renderRuns({
      runs: [aRun({ status: "running" }), archiveGone],
    });

    await expect.poll(() => runsView.run(0).status()).toBe("Running");
    expect(await runsView.run(0).resultToggle.count()).toBe(0);
    expect(await runsView.run(1).resultToggle.count()).toBe(0);
    expect(await runsView.run(1).error.textContent()).toBe(
      'Ref "e3" does not match a present instance.'
    );
  });

  it("shows when its run is asked to show, even from a collapsed run", async () => {
    const { focusRun } = renderRuns({
      runs: [aRun({ result: '"Eggs"' }), aRun({ id: "1", result: '"Milk"' })],
    });
    const run = runsView.run(1);
    await run.toggle.click();
    await expect.poll(() => run.resultToggle.count()).toBe(0);

    focusRun("1");

    await expect.poll(() => run.result.textContent()).toBe('"Milk"');
    expect(await runsView.run(0).result.count()).toBe(0);
  });
});

describe("a run's arguments", () => {
  it("keeps a removed member's name while marking it gone and disabling its hover", async () => {
    const { onHover } = renderRuns({
      canHighlight: () => false,
      runs: [
        aRun({
          interactions: [anInteraction({ member: "ListPage.dismissButton" })],
        }),
      ],
    });
    const target = runsView.run(0).interactionTarget(0);
    await expect
      .poll(() => target.textContent())
      .toBe("ListPage.dismissButton");
    expect(await target.getAttribute("data-gone")).toBe("true");
    expect(await target.getAttribute("title")).not.toContain(
      "Hover to highlight"
    );
    await target.hover();
    expect(onHover).not.toHaveBeenCalled();
  });
  it("highlights a collection element's member by the element its call acted on, and nothing once that element is gone", async () => {
    // Only `e7`, the element the first call acted on, is still on the page.
    const { onHover } = renderRuns({
      canHighlight: (target) =>
        "elementKey" in target && target.elementKey === "d1:7",
      runs: [
        aRun({
          interactions: [
            anInteraction({
              member: "ListPage.items[1].archiveButton",
              elementKey: "d1:7",
            }),
            anInteraction({
              member: "ListPage.items[1].archiveButton",
              elementKey: "d1:9",
            }),
            anInteraction({ member: "ListPage.items[2].archiveButton" }),
          ],
        }),
      ],
    });
    const target = (index: number) => runsView.run(0).interactionTarget(index);
    await expect
      .poll(() => target(0).textContent())
      .toBe("ListPage.items[1].archiveButton");
    expect(await target(0).getAttribute("data-gone")).toBeNull();
    await target(0).hover();
    expect(onHover).toHaveBeenLastCalledWith({ elementKey: "d1:7" });
    await runsView.header.hover();
    onHover.mockClear();

    for (const gone of [1, 2]) {
      expect(await target(gone).getAttribute("data-gone")).toBe("true");
      await target(gone).hover();
    }
    expect(onHover).not.toHaveBeenCalled();
  });
  it("aren't shown when there are none", async () => {
    renderRuns({ runs: [aRun({ arguments: {} })] });

    await expect.poll(() => runsView.run(0).status()).toBe("Succeeded");
    expect(await runsView.run(0).arguments.count()).toBe(0);
    expect(await runsView.run(0).root.textContent()).not.toContain("{}");
  });

  it("are shown with their null and falsy fields", async () => {
    const args = { text: "", copies: 0, urgent: false, note: null };
    renderRuns({ runs: [aRun({ arguments: args })] });

    await expect
      .poll(() => runsView.run(0).arguments.textContent())
      .toBe(JSON.stringify(args));
  });
});

it("highlights targets on keyboard focus and clears highlights on blur or pointer exit", async () => {
  const { onHover } = renderRuns({
    runs: [
      aRun({
        interactions: [anInteraction({ member: "ListPage.addItemButton" })],
      }),
    ],
  });
  const run = runsView.run(0);
  const target = run.interactionTarget(0);
  await target.focus();
  expect(onHover).toHaveBeenLastCalledWith({ path: "ListPage.addItemButton" });
  expect(await target.getAttribute("data-gone")).toBeNull();
  await run.toggle.focus();
  expect(onHover).toHaveBeenLastCalledWith(undefined);
  await target.hover();
  expect(onHover).toHaveBeenLastCalledWith({ path: "ListPage.addItemButton" });
  await runsView.header.hover();
  expect(onHover).toHaveBeenLastCalledWith(undefined);
});

it("does not highlight an unavailable target on focus or blur", async () => {
  const { onHover } = renderRuns({
    canHighlight: () => false,
    runs: [
      aRun({
        interactions: [anInteraction({ member: "ListPage.addItemButton" })],
      }),
    ],
  });
  await runsView.run(0).interactionTarget(0).focus();
  await runsView.run(0).toggle.focus();
  await runsView.run(0).interactionTarget(0).hover();
  await runsView.header.hover();
  expect(onHover).not.toHaveBeenCalled();
});

it("omits an empty interaction list and the result of an unfinished run, and shows what a failed run's Caller received besides its error", async () => {
  const changes = JSON.stringify({ changes: "Basket po1" }, null, 2);
  renderRuns({
    runs: [
      aRun({ result: '"Done"' }),
      aRun({ status: "failed", error: "The basket is full.", result: changes }),
      aRun({ status: "running", result: '"Partial"' }),
    ],
  });
  await expect.poll(() => runsView.runs.count()).toBe(3);
  expect(
    await runsView
      .run(0)
      .card.getByRole("list", { name: "Interactions" })
      .count()
  ).toBe(0);
  expect(await runsView.run(1).error.textContent()).toBe("The basket is full.");
  expect(await runsView.run(1).resultText()).toBe(
    '{\n  "changes": "Basket po1"\n}'
  );
  expect(await runsView.run(2).resultToggle.count()).toBe(0);
});
