import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  InspectorContract,
  InspectorObserver,
  InspectorRun,
  InspectorState,
} from "@ayme-dev/ayme/inspector";

import { createInspectorClient, emptyInspectorState } from "./inspectorClient";
import { isInspectorOwnMutation, usePageLook } from "./usePageLook";

// Integration tests: what starts a new look at the page, and what holds one back.

const attributeChange = (attributeName: string) =>
  ({
    type: "attributes",
    attributeName,
    target: document.createElement("button"),
  }) as unknown as MutationRecord;

it("counts a change inside its host as its own", () => {
  const host = document.createElement("div");
  host.setAttribute("data-ayme-inspector-host", "");
  expect(
    isInspectorOwnMutation({
      type: "childList",
      target: host,
    } as unknown as MutationRecord)
  ).toBe(true);
});

it("counts the page's own changes as the page's", () => {
  expect(isInspectorOwnMutation(attributeChange("class"))).toBe(false);
  expect(isInspectorOwnMutation(attributeChange(""))).toBe(false);
});

describe("the Inspector's looks at the page", () => {
  const emptyLook = {
    projected: { roots: [] },
    refs: [],
    targets: [],
    targetsByRef: {},
    elementToolTargets: {},
    controls: {},
    rootedInstances: {},
  };

  /** Mounts the hook over a transport that counts the looks. */
  function mount(external: boolean, runs: InspectorState["runs"] = []) {
    let looks = 0;
    let state: InspectorState = {
      ...emptyInspectorState,
      // Newer than the client's empty state, which it keeps otherwise.
      revision: emptyInspectorState.revision + 1,
      runs,
      pageObjects: [
        {
          id: "po1",
          tools: [{ name: "ListPage.addItem" }, { name: "ListPage.clear" }],
        },
        { id: "po2", tools: [{ name: "TodoPage.archive" }] },
      ] as unknown as InspectorState["pageObjects"],
    };
    let observer: InspectorObserver | undefined;
    const transport = {
      getState: async () => state,
      subscribe: (subscribed: InspectorObserver) => {
        observer = subscribed;
        return () => {};
      },
      look: async () => (looks++, emptyLook),
    } as unknown as InspectorContract;
    const client = createInspectorClient(transport, { external });
    function Probe() {
      usePageLook({ onLook: () => {}, client });
      return null;
    }
    const container = document.createElement("div");
    const root = createRoot(container);
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    act(() => root.render(createElement(Probe)));
    return {
      looks: () => looks,
      /** The Run log tells of a Run of `tool`, as far as it has come. */
      tellRun: (tool: string, run: Partial<InspectorRun>) => {
        state = {
          ...state,
          revision: state.revision + 1,
          runs: [{ id: "1", tool, interactions: [], ...run } as InspectorRun],
        };
        act(() => observer?.onEvent({ type: "state", state }));
      },
      unmount: () => act(() => root.unmount()),
    };
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([
    { tool: "ListPage.addItem", where: "a window of its own", external: true },
    { tool: "ListPage.addItem", where: "the page", external: false },
    // What `ayme page-objects` and `ayme tools` run.
    { tool: "page_objects", where: "a window of its own", external: true },
  ])(
    "starts no look during a Run of $tool and one when it ends, in $where",
    async ({ tool, external }) => {
      const probe = mount(external);
      await act(() => vi.advanceTimersByTimeAsync(300));
      const before = probe.looks();

      probe.tellRun(tool, { status: "running" });
      document.body.append(document.createElement("button"));
      await act(() => vi.advanceTimersByTimeAsync(4000));
      probe.tellRun(tool, {
        status: "running",
        interactions: [{ operation: "click" }],
      });
      await act(() => vi.advanceTimersByTimeAsync(4000));
      expect(probe.looks()).toBe(before);

      probe.tellRun(tool, { status: "succeeded" });
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(probe.looks()).toBe(before + 1);
      probe.unmount();
    }
  );

  it.each([
    { where: "a window of its own", external: true },
    { where: "the page", external: false },
  ])(
    "takes its first look during a Run under way when it opens in $where, and no other until it ends",
    async ({ external }) => {
      const run = { id: "1", tool: "ListPage.addItem", interactions: [] };
      const probe = mount(external, [
        { ...run, status: "running" } as unknown as InspectorRun,
      ]);
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(probe.looks()).toBe(1);

      document.body.append(document.createElement("button"));
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(probe.looks()).toBe(1);

      probe.tellRun(run.tool, { status: "succeeded" });
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(probe.looks()).toBe(2);
      probe.unmount();
    }
  );

  it("keeps looking during a WebMCP Tool's Run, which may never end", async () => {
    const probe = mount(true);
    await act(() => vi.advanceTimersByTimeAsync(300));
    const before = probe.looks();

    probe.tellRun("place-order", { status: "running" });
    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(probe.looks()).toBeGreaterThan(before + 1);
    probe.unmount();
  });

  it("looks at the page on a timer, which its own document's changes do not start", async () => {
    const probe = mount(true);
    await act(() => vi.advanceTimersByTimeAsync(300));
    const first = probe.looks();
    expect(first).toBe(1);

    document.body.append(document.createElement("button"));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(probe.looks()).toBe(first);
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(probe.looks()).toBeGreaterThan(first);
    probe.unmount();
  });

  it("looks again at once when its own document changes, if the Inspector is in the page", async () => {
    const probe = mount(false);
    await act(() => vi.advanceTimersByTimeAsync(300));
    const first = probe.looks();

    document.body.append(document.createElement("button"));
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(probe.looks()).toBeGreaterThan(first);
    probe.unmount();
  });
});
