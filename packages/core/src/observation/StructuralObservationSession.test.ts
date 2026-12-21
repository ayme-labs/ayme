import { describe, expect, it } from "vitest";
import { MonotonicTimeMsSchema } from "../capture/MonotonicTimeMs";
import { PageIdSchema } from "../capture/PageId";
import { StructuralTree } from "../tree/StructuralTree";
import { SyntheticAriaRefFactory } from "../tree/SyntheticAriaRefFactory";
import { AriaRefSchema } from "../tree/StructuralTypes";
import { StructuralObservationSession } from "./StructuralObservationSession";
import { VisitIdSchema } from "./Visit";

const PAGE = PageIdSchema.parse("page@test");

function sessionWithClock(values: number[]): StructuralObservationSession {
  let index = 0;
  return new StructuralObservationSession({
    clock: {
      now: () =>
        MonotonicTimeMsSchema.parse(values[index++] ?? values.at(-1) ?? 0),
    },
  });
}

describe("StructuralObservationSession", () => {
  it("exposes recorded visits through a defensive copy", () => {
    const session = sessionWithClock([10]);
    session.recordNavigation({
      pageId: PAGE,
      url: "https://example.test/one",
      cause: "initial",
    });
    const visits = session.getVisits();
    visits.push({
      id: VisitIdSchema.parse("visit_999"),
      pageId: PAGE,
      urls: ["https://example.test/fake"],
    });
    visits[0]!.urls.push("https://example.test/mutated");

    expect(session.getVisits()).toEqual([
      expect.objectContaining({
        pageId: PAGE,
        urls: ["https://example.test/one"],
      }),
    ]);
  });

  it("returns the Visit it stored when a navigation starts one", () => {
    const session = sessionWithClock([1, 2]);

    const first = session.recordNavigation({
      pageId: PAGE,
      url: "https://example.test/one",
      cause: "initial",
    });
    const second = session.recordNavigation({
      pageId: PAGE,
      url: "https://example.test/two",
      cause: "navigate",
    });

    if (first.kind !== "visit-started" || second.kind !== "visit-started")
      throw new Error("Expected both navigations to start a Visit.");
    expect(session.getVisits().map((visit) => visit.id)).toEqual([
      first.visit.id,
      second.visit.id,
    ]);
  });

  it("orders visits by the session timeline and ignores normalized duplicate URLs", () => {
    const session = sessionWithClock([20, 10, 30]);

    session.recordNavigation({
      pageId: PAGE,
      url: "https://example.test/two",
      cause: "initial",
    });
    session.recordNavigation({
      pageId: PAGE,
      url: "https://example.test/one",
      cause: "navigate",
    });
    const duplicate = session.recordNavigation({
      pageId: PAGE,
      url: "https://EXAMPLE.test/two",
      cause: "navigate",
    });

    expect(duplicate).toEqual({ kind: "ignored" });
    expect(session.getVisits().map((visit) => visit.urls)).toEqual([
      ["https://example.test/one"],
      ["https://example.test/two"],
    ]);
  });

  it("keeps hash-only navigations in the current visit URL history", () => {
    const session = sessionWithClock([1, 2]);

    session.recordNavigation({
      pageId: PAGE,
      url: "https://example.test/",
      cause: "initial",
    });
    const registration = session.recordNavigation({
      pageId: PAGE,
      url: "https://example.test/#details",
      cause: "navigate",
    });

    expect(registration.kind).toBe("navigation-recorded");
    expect(session.getVisits()[0]?.urls).toEqual([
      "https://example.test/",
      "https://example.test/#details",
    ]);
  });

  it.each([
    // Same origin and pathname: the current visit continues.
    ["https://example.test/rick", "https://example.test/rick?date=2026-11-06"],
    [
      "https://example.test/owner/repo/issues",
      "https://example.test/owner/repo/issues?q=is%3Aissue+state%3Aopen",
    ],
    [
      "https://example.test/rick?date=2026-11-06",
      "https://example.test/rick?date=2026-11-06&month=2026-12",
    ],
    ["https://example.test/rick?date=2026-11-06", "https://example.test/rick"],
    ["https://example.test/rick?a=1#x", "https://example.test/rick?a=2#y"],
    ["https://example.test/rick?a=1", "https://example.test/rick?a=2#y"],
    ["https://example.test/a#x", "https://example.test/a#y"],
  ])("keeps %s -> %s in the current visit", (from, to) => {
    const session = sessionWithClock([1, 2]);
    session.recordNavigation({ pageId: PAGE, url: from, cause: "initial" });

    const registration = session.recordNavigation({
      pageId: PAGE,
      url: to,
      cause: "navigate",
    });

    expect(registration.kind).toBe("navigation-recorded");
    expect(session.getVisits()).toHaveLength(1);
    expect(session.getVisits()[0]?.urls).toEqual([from, to]);
  });

  it.each([
    // A different pathname or origin opens a visit, whatever the query says.
    [
      "https://example.test/owner/repo/tree/main/source",
      "https://example.test/owner/repo/tree/main/source/core",
    ],
    ["https://example.test/rick?a=1", "https://example.test/cart?a=1"],
    ["https://example.test/rick?a=1", "https://other.test/rick?a=1"],
    ["https://example.test/rick", "http://example.test/rick?a=1"],
    ["not a url", "not a url?a=1"],
    // Opaque origins all serialize as "null": the host and scheme still tell them apart.
    ["about:blank", "data:blank"],
    ["file://one/a?x=1", "file://two/a?x=2"],
  ])("starts a new visit for %s -> %s", (from, to) => {
    const session = sessionWithClock([1, 2]);
    session.recordNavigation({ pageId: PAGE, url: from, cause: "initial" });

    const registration = session.recordNavigation({
      pageId: PAGE,
      url: to,
      cause: "navigate",
    });

    expect(registration.kind).toBe("visit-started");
    expect(session.getVisits()).toHaveLength(2);
  });
});

it.each(["https://example.test/two", "https://example.test/#details"])(
  "records a repeated navigation only once: %s",
  (url) => {
    const session = sessionWithClock([1, 2, 3]);
    session.recordNavigation({
      pageId: PAGE,
      url: "https://example.test/",
      cause: "initial",
    });
    const signal = { pageId: PAGE, url, cause: "navigate" } as const;
    expect(session.recordNavigation(signal).kind).not.toBe("ignored");
    const visits = session.getVisits();
    expect(session.recordNavigation(signal)).toEqual({ kind: "ignored" });
    expect(session.getVisits()).toEqual(visits);
  }
);

describe("StructuralObservationSession identity ledger", () => {
  const ref = AriaRefSchema.parse;

  function recordingSession() {
    let now = 0;
    const session = new StructuralObservationSession({
      clock: { now: () => ++now },
    });
    const observe = (yaml: string, resolve?: () => Promise<StructuralTree>) => {
      const observed = StructuralTree.fromAriaSnapshotYaml(
        yaml,
        new SyntheticAriaRefFactory()
      );
      return session.recordObservation({
        kind: "observation",
        pageId: PAGE,
        tree: { resolve: resolve ?? (async () => observed) },
      });
    };
    const navigate = (url: string, cause: "initial" | "navigate") =>
      session.recordNavigation({ pageId: PAGE, url, cause });
    const ledger = () => session.readIdentityLedger(PAGE, (read) => read);
    return { session, observe, navigate, ledger };
  }

  it("reconciles observations in recording order", async () => {
    const { observe, navigate, ledger } = recordingSession();
    navigate("https://example.test/", "initial");
    observe('- button "Save" [ref=e1]');
    observe('- button "Save" [ref=e4]\n- status "Saved" [ref=e5]');

    const read = await ledger();

    expect(read.resolve(ref("e1"))).toMatchObject({ currentRef: "e4" });
  });

  it("keeps continuity across a same-document route change", async () => {
    const { observe, navigate, ledger } = recordingSession();
    navigate("https://example.test/", "initial");
    observe('- button "Save" [ref=e1]\n- status "Draft" [ref=e2]');
    navigate("https://example.test/orders", "navigate");
    observe('- button "Save" [ref=e3]\n- status "Draft" [ref=e4]');
    observe('- button "Save" [ref=e5]');

    const read = await ledger();

    expect(read.resolve(ref("e1"))).toMatchObject({
      status: "resolved",
      currentRef: "e5",
    });
    expect(read.resolve(ref("e2"))).toMatchObject({
      status: "unresolved",
      reason: "removed",
    });
  });

  it("keeps each page's identities apart when two pages reuse the same refs", async () => {
    const { session } = recordingSession();
    const other = PageIdSchema.parse("page@other");
    const observeOn = (pageId: typeof PAGE, yaml: string) => {
      const observed = StructuralTree.fromAriaSnapshotYaml(
        yaml,
        new SyntheticAriaRefFactory()
      );
      session.recordObservation({
        kind: "observation",
        pageId,
        tree: { resolve: async () => observed },
      });
    };
    observeOn(PAGE, '- button "Save" [ref=e1]');
    observeOn(other, '- link "Home" [ref=e1]');
    observeOn(PAGE, '- button "Save" [ref=e3]');
    observeOn(other, '- link "Home" [ref=e5]');

    const onPage = await session.readIdentityLedger(PAGE, (read) => read);
    const onOther = await session.readIdentityLedger(other, (read) => read);

    expect(onPage.resolve(ref("e1"))).toMatchObject({ currentRef: "e3" });
    expect(onOther.resolve(ref("e1"))).toMatchObject({ currentRef: "e5" });
    expect(onPage.resolve(ref("e5"))).toMatchObject({ reason: "unknown-ref" });
  });

  it("hands `read` the observation it last reconciled", async () => {
    const { session, observe } = recordingSession();
    observe('- button "Save" [ref=e1]');
    const latest = observe('- button "Save" [ref=e2]');

    await expect(
      session.readIdentityLedger(PAGE, (_, through) => through)
    ).resolves.toBe(latest);
  });

  it("fails the read, rather than skipping lineage, when an observation does not resolve", async () => {
    const { observe, ledger } = recordingSession();
    observe('- button "Save" [ref=e1]');
    let broken = true;
    observe('- button "Save" [ref=e2]', async () => {
      if (broken) throw new Error("unresolvable");
      return StructuralTree.fromAriaSnapshotYaml(
        '- button "Save" [ref=e2]',
        new SyntheticAriaRefFactory()
      );
    });

    await expect(ledger()).rejects.toThrow("unresolvable");
    broken = false;
    expect((await ledger()).resolve(ref("e1"))).toMatchObject({
      currentRef: "e2",
    });
  });

  it("drops an observation the ledger rejects, failing only the read that reached it", async () => {
    const { observe, ledger } = recordingSession();
    observe('- button "Save" [ref=e1]');
    observe('- button "Save" [ref=e2]\n- button "Cancel" [ref=e2]');

    await expect(ledger()).rejects.toThrow(
      "Structural Ref e2 names more than one node"
    );
    expect((await ledger()).resolve(ref("e1"))).toMatchObject({
      currentRef: "e1",
    });

    observe('- button "Save" [ref=e3]');
    expect((await ledger()).resolve(ref("e1"))).toMatchObject({
      currentRef: "e3",
    });
  });
});

describe("StructuralObservationSession readChange", () => {
  const ref = AriaRefSchema.parse;

  function recordingSession() {
    let now = 0;
    const session = new StructuralObservationSession({
      clock: { now: () => ++now },
    });
    const observe = (yaml: string, pageId = PAGE) => {
      const observed = StructuralTree.fromAriaSnapshotYaml(
        yaml,
        new SyntheticAriaRefFactory()
      );
      return session.recordObservation({
        kind: "observation",
        pageId,
        tree: { resolve: async () => observed },
      });
    };
    const navigate = (url: string, cause: "initial" | "navigate") =>
      session.recordNavigation({ pageId: PAGE, url, cause });
    return { session, observe, navigate };
  }

  it("reads what changed between two observations, keeping the identity of the nodes present in both", async () => {
    const { session, observe } = recordingSession();
    const from = observe('- button "Save" [ref=e1]\n- status "Draft" [ref=e2]');
    const to = observe(
      '- button "Save" [ref=e1]\n- status "Saved" [ref=e2]\n- alert "Done" [ref=e3]'
    );

    const change = await session.readChange(PAGE, from, to);

    expect(change.getNodesByStatus("added").map((node) => node.ref)).toEqual([
      "e3",
    ]);
    expect(change.getNodesByStatus("removed")).toEqual([]);
    expect(change.getNode(ref("e2"))?.status).toMatchObject({
      kind: "updated",
      selfChanged: true,
    });
    expect(change.getBeforeNodeForAfterRef(ref("e1"))?.ref).toBe("e1");
    expect(change.getNode(ref("e1"))?.status).toEqual({ kind: "unchanged" });
  });

  it("reads across the observations in between and across a same-document route change", async () => {
    const { session, observe, navigate } = recordingSession();
    navigate("https://example.test/", "initial");
    const from = observe('- button "Save" [ref=e1]\n- status "Draft" [ref=e2]');
    observe('- button "Save" [ref=e1]\n- status "Saving" [ref=e2]');
    navigate("https://example.test/orders", "navigate");
    const to = observe('- button "Save" [ref=e1]\n- list "Orders" [ref=e4]');

    const change = await session.readChange(PAGE, from, to);

    expect(change.getNodesByStatus("added").map((node) => node.ref)).toEqual([
      "e4",
    ]);
    expect(change.getNodesByStatus("removed").map((node) => node.ref)).toEqual([
      "e2",
    ]);
    expect(change.getNode(ref("e1"))?.status).toEqual({ kind: "unchanged" });
  });

  it("reads a node removed and replaced by a look-alike in between as removed and added, as the ledger has it", async () => {
    const { session, observe } = recordingSession();
    const from = observe(
      '- document [ref=e0]:\n  - button "Save" [ref=e1]\n  - status "Draft" [ref=e9]'
    );
    observe('- document [ref=e0]:\n  - status "Draft" [ref=e9]');
    const to = observe(
      '- document [ref=e0]:\n  - button "Save" [ref=e2]\n  - status "Draft" [ref=e9]'
    );

    const change = await session.readChange(PAGE, from, to);

    expect(change.getNodesByStatus("removed").map((node) => node.ref)).toEqual([
      "e1",
    ]);
    expect(change.getNodesByStatus("added").map((node) => node.ref)).toEqual([
      "e2",
    ]);
    expect(change.getBeforeNodeForAfterRef(ref("e2"))).toBeNull();
    expect(change.getNode(ref("e9"))?.status).toEqual({ kind: "unchanged" });
    const ledger = await session.readIdentityLedger(PAGE, (read) => read);
    expect(ledger.resolve(ref("e1"))).toMatchObject({
      status: "unresolved",
      reason: "removed",
    });
  });

  it("refuses an observation of another page", async () => {
    const { session, observe } = recordingSession();
    const from = observe('- button "Save" [ref=e1]');
    const other = observe(
      '- button "Save" [ref=e1]',
      PageIdSchema.parse("page@other")
    );

    await expect(session.readChange(PAGE, from, other)).rejects.toThrow(
      "page@other"
    );
  });
});
