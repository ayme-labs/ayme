import type { Page } from "@playwright/test";
import { describe, expect, it, onTestFinished } from "vitest";

import type {
  ElementInputs,
  InPage,
  InPageHost,
} from "../../src/in-page/host/inPage";
import type {
  PageObjectConstructor,
  createPomRegistry,
  registerCompiledPom,
} from "../../src/page-objects/application";
import type { inPageDriver } from "../../src/page-objects/infrastructure";
import type { ayme } from "../../src/page-objects/domain";

/**
 * The Page Object registry, as one lane builds it: the built package's in
 * Node, the source's in the browser. It runs unchanged over either.
 */
export type PageObjectsKit = {
  ayme: typeof ayme;
  createPomRegistry: typeof createPomRegistry;
  inPageDriver: typeof inPageDriver;
  registerCompiledPom: typeof registerCompiledPom;
};

/**
 * One runtime the in-page module's contract runs on: Playwright Lite in the
 * browser, or real Playwright in Node against the built package.
 */
export type { PageObjectConstructor };
export type InPageLane = {
  /** A page showing a fresh, empty document. */
  newPage(): Promise<Page>;
  /** A new host, other than every one before it, of `version` or else this package's. */
  createHost(page: Page, version?: string): InPageHost;
  /** Loads the page's document again and answers the Page that shows the next one. */
  reload(page: Page): Promise<Page>;
  /**
   * The Page that shows the next document `page` loads, once it has loaded:
   * asked before the page starts the load itself.
   */
  nextDocument(page: Page): Promise<Page>;
  /**
   * Holds the response of the next document `page` loads until `until`
   * settles, so the old document is not replaced before then. Real Chromium
   * can drop what the old document sends once the next one has committed; a
   * lane that loads where no message can be dropped holds nothing. Settle
   * `until` before evaluating in the old document again: while its load is
   * held, Chromium may not answer there, and the test would wait on itself.
   */
  holdNextLoad(page: Page, until: Promise<unknown>): Promise<void>;
  /** The Page Object registry this lane runs over the module. */
  pageObjects: PageObjectsKit;
  /** Whether a host outlives a full load of its page, as a Node host does and the page's own runtime does not. */
  hostsOutliveLoads: boolean;
};

/** Replaces the page's body, in the page's own realm on either runtime. */
async function setBody(page: Page, html: string) {
  await page.evaluate(`document.body.innerHTML = ${JSON.stringify(html)}`);
}

/** The boxes Playwright draws now, one per highlighted element, in the lane's open overlay. */
async function highlightBoxes(page: Page) {
  return page.locator("x-pw-highlight").evaluateAll((boxes) =>
    boxes
      .map((box) => ({
        outlineStyle: (box as HTMLElement).style.outlineStyle,
        outlineColor: (box as HTMLElement).style.outlineColor,
        bounds: box.getBoundingClientRect().toJSON() as {
          x: number;
          y: number;
          width: number;
          height: number;
        },
        shown: (box as HTMLElement).style.display === "block",
      }))
      .filter(({ shown }) => shown)
  );
}

/** Every attribute of every element outside Playwright's overlay, to compare before and after. */
function appAttributes(page: Page) {
  return page.evaluate(`[...document.querySelectorAll("*")]
    .filter((element) => element.localName !== "x-pw-glass")
    .map((element) => [element.localName, ...[...element.attributes].map((a) => a.name + "=" + a.value)].join(" "))`);
}

/** The roots each host's `labelling` watch probes. */
const labellers = new WeakMap<
  InPage,
  { roots: readonly (readonly [label: string, selector: string])[] }
>();

/**
 * Runs one probe run of `inPageOf` that probes `roots`, each with its label,
 * so the host's later captures place them while its watch lasts.
 */
async function labelling(
  inPageOf: InPage,
  page: Page,
  roots: readonly (readonly [label: string, selector: string])[]
) {
  let labeller = labellers.get(inPageOf);
  if (!labeller) {
    const held = { roots };
    labeller = held;
    labellers.set(inPageOf, held);
    // The host's labels last as long as its watch does: it ends with the test.
    const stop = inPageOf.watch(async () => {
      await Promise.all(
        held.roots.map(([label, selector]) =>
          inPageOf.probe(page.locator(selector), label)
        )
      );
    });
    onTestFinished(stop);
  }
  labeller.roots = roots;
  inPageOf.refresh();
  await inPageOf.probed();
}

/** Every Structural Ref a capture text prints, in order. */
function refsIn(text: string): string[] {
  return [...text.matchAll(/\[ref=([^\]]+)\]/g)].map(([, ref]) => ref!);
}

/** The ref `text` prints on the line naming `name`. */
function refOf(text: string, name: string): string {
  const line = text.split("\n").find((candidate) => candidate.includes(name));
  const ref = line && refsIn(line)[0];
  if (!ref) throw new Error(`No ref for ${name} in:\n${text}`);
  return ref;
}

/** The in-page module's contract, as every host sees it through `inPage(page)`. */
export function inPageContract(lane: InPageLane) {
  it("the first host installs the module and a later host binds to it", async () => {
    const page = await lane.newPage();
    const first = lane.createHost(page);
    const later = lane.createHost(page);

    const installed = await first.inPage(page).bound();
    const bound = await later.inPage(page).bound();

    expect(installed.installedBy).toBe(installed.host);
    expect(bound).toEqual({
      document: installed.document,
      version: installed.version,
      installedBy: installed.host,
      host: expect.any(String),
    });
    expect(bound.host).not.toBe(installed.host);
  });

  it("hosts that reach a document at once still share one module", async () => {
    const page = await lane.newPage();
    const hosts = [1, 2, 3].map(() => lane.createHost(page));

    const bound = await Promise.all(
      hosts.map((host) => host.inPage(page).bound())
    );

    expect(new Set(bound.map(({ document }) => document)).size).toBe(1);
    expect(new Set(bound.map(({ installedBy }) => installedBy)).size).toBe(1);
    expect(bound.map(({ host }) => host)).toContain(bound[0]!.installedBy);
  });

  it("a host has one InPage per Page and binds it as often as asked", async () => {
    const page = await lane.newPage();
    const host = lane.createHost(page);

    const first = await host.inPage(page).bound();
    const again = await host.inPage(page).bound();

    expect(host.inPage(page)).toBe(host.inPage(page));
    expect(again).toEqual(first);
  });

  it("a host of another version gets a version error, and the document keeps its one module", async () => {
    const page = await lane.newPage();
    const installed = await lane.createHost(page, "1.0.0").inPage(page).bound();

    await expect(
      lane.createHost(page, "2.0.0").inPage(page).bound()
    ).rejects.toMatchObject({
      name: "InPageVersionError",
      message:
        "This document runs ayme's in-page module 1.0.0; this host is 2.0.0.",
    });
    const later = await lane.createHost(page, "1.0.0").inPage(page).bound();

    expect(later.document).toBe(installed.document);
    expect(later.installedBy).toBe(installed.host);
  });

  it("a page script cannot replace the module", async () => {
    const page = await lane.newPage();
    const installed = await lane.createHost(page).inPage(page).bound();

    // A string, so Playwright Lite runs it in the page's own realm too.
    const replaced = await page.evaluate(`(() => {
      const slot = Symbol.for("ayme.inPage");
      try {
        globalThis[slot] = undefined;
      } catch {
        // Strict code throws on the write; the module stays either way.
      }
      return Reflect.deleteProperty(globalThis, slot);
    })()`);
    const later = await lane.createHost(page).inPage(page).bound();

    expect(replaced).toBe(false);
    expect(later.document).toBe(installed.document);
    expect(later.installedBy).toBe(installed.host);
  });

  it("two pages have a module each", async () => {
    const [one, other] = [await lane.newPage(), await lane.newPage()];

    const [first, second] = [
      await lane.createHost(one).inPage(one).bound(),
      await lane.createHost(other).inPage(other).bound(),
    ];

    expect(second.document).not.toBe(first.document);
  });

  it("a full load gives the next document a new token and a module of its own", async () => {
    const page = await lane.newPage();
    const before = await lane.createHost(page).inPage(page).bound();

    const next = await lane.reload(page);
    const after = await lane.createHost(next).inPage(next).bound();

    expect(after.document).not.toBe(before.document);
    expect(after.installedBy).toBe(after.host);
  });

  it.runIf(lane.hostsOutliveLoads)(
    "a host that outlives a full load binds the next document, installing it there",
    async () => {
      const page = await lane.newPage();
      const host = lane.createHost(page);
      const before = await host.inPage(page).bound();

      const next = await lane.reload(page);
      const after = await host.inPage(next).bound();

      expect(after.document).not.toBe(before.document);
      expect(after.host).toBe(before.host);
      expect(after.installedBy).toBe(before.host);
    }
  );

  it("a capture gives the document's distilled and full text, a ref on every node", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      "<main><h1>Groceries</h1><p>Two items</p><button>Add item</button></main>"
    );
    const host = lane.createHost(page);

    const capture = await host.inPage(page).capture();

    expect(capture).toEqual({
      document: (await host.inPage(page).bound()).document,
      url: page.url(),
      distilledText: [
        "- main [ref=e2]:",
        '  - heading "Groceries" [level=1] [ref=e3]',
        "  - paragraph [ref=e4]: Two items",
        '  - button "Add item" [ref=e5]',
      ].join("\n"),
      fullText: expect.stringContaining('- button "Add item" [ref=e5]'),
      excludedRefs: [],
      roots: [],
    });
  });

  it("two hosts capturing one document over 100 additions never give two elements one ref", async () => {
    const page = await lane.newPage();
    await setBody(page, '<ul aria-label="Items"></ul>');
    const [one, other] = [lane.createHost(page), lane.createHost(page)];
    const refsByItem = new Map<string, string>();

    for (let item = 1; item <= 100; item += 1) {
      await page.evaluate(
        `document.querySelector("ul").insertAdjacentHTML("afterbegin", "<li><button>Item ${item}</button></li>")`
      );
      // Whichever host sees an element first mints its ref.
      const hosts = item % 2 ? [one, other] : [other, one];
      for (const host of hosts) {
        const { fullText } = await host.inPage(page).capture();
        const refs = refsIn(fullText);
        expect(new Set(refs).size, fullText).toBe(refs.length);
        for (let seen = 1; seen <= item; seen += 1) {
          const ref = refOf(fullText, `"Item ${seen}"`);
          expect(refsByItem.get(`Item ${seen}`) ?? ref).toBe(ref);
          refsByItem.set(`Item ${seen}`, ref);
        }
      }
    }
    expect(new Set(refsByItem.values()).size).toBe(100);
    // 300 round trips: about 3 s alone, so a loaded machine needs headroom.
  }, 20_000);

  it("a root without a node of its own gets one synthetic ref per element, whichever host labels it", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      '<div role="none" id="a"><button>One</button></div><div role="none" id="b"><button>Two</button></div>'
    );
    const [one, other] = [lane.createHost(page), lane.createHost(page)];

    await labelling(one.inPage(page), page, [["ListPage", "#a"]]);
    const first = await one.inPage(page).capture();
    await labelling(other.inPage(page), page, [["CartPage", "#b"]]);
    const second = await other.inPage(page).capture();
    await labelling(other.inPage(page), page, [
      ["CartPage", "#b"],
      ["ListPage", "#a"],
    ]);
    const both = await other.inPage(page).capture();

    const [listPage] = first.roots;
    const [cartPage] = second.roots;
    expect(listPage).toEqual({
      labels: ["ListPage"],
      syntheticRef: expect.stringMatching(/^s_/),
      descendantRefs: [refOf(first.fullText, '"One"')],
    });
    expect(cartPage).toEqual({
      labels: ["CartPage"],
      syntheticRef: expect.stringMatching(/^s_/),
      descendantRefs: [refOf(second.fullText, '"Two"')],
    });
    if (
      !listPage ||
      !cartPage ||
      !("syntheticRef" in listPage) ||
      !("syntheticRef" in cartPage)
    )
      throw new Error("Both roots are synthetic.");
    expect(cartPage.syntheticRef).not.toBe(listPage.syntheticRef);
    expect(
      both.roots.map((root) => "syntheticRef" in root && root.syntheticRef)
    ).toEqual([cartPage.syntheticRef, listPage.syntheticRef]);
    expect(
      await page.locator(`ayme-ref=${listPage.syntheticRef}`).getAttribute("id")
    ).toBe("a");
  });

  it("a capture leaves out the refs under what the host ignores and under its absent roots", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      '<button>Kept</button><aside id="ignored"><button>Ignored</button></aside><section id="absent" aria-label="Absent part" style="height:0"><button>Absent</button></section>'
    );
    const host = lane.createHost(page);
    await labelling(host.inPage(page), page, [["Absent", "#absent"]]);

    const capture = await host.inPage(page).capture({
      elements: { ignores: [{ selector: "#ignored" }] },
    });

    expect(capture.excludedRefs).toEqual([
      refOf(capture.fullText, "complementary"),
      refOf(capture.fullText, '"Ignored"'),
      refOf(capture.fullText, 'region "Absent part"'),
      refOf(capture.fullText, '"Absent"'),
    ]);
  });

  describe("the excluded-subtree mark", () => {
    const marked =
      '<button>Kept</button><aside id="panel" data-ayme-exclude><button>Panel</button></aside>';

    it("a capture leaves out the refs under a subtree that carries the mark, whoever captures", async () => {
      const page = await lane.newPage();
      await setBody(page, marked);
      const host = lane.createHost(page);

      const capture = await host.inPage(page).capture();

      expect(capture.excludedRefs).toEqual([
        refOf(capture.fullText, "complementary"),
        refOf(capture.fullText, '"Panel"'),
      ]);
    });

    it("reach sees through a marked subtree that covers an element, and leaves the page as it was", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        `<button>Save</button><div data-ayme-exclude style="position:fixed;inset:0"><style>[data-ayme-hit-test-through], [data-ayme-hit-test-through] * { pointer-events: none !important }</style></div>`
      );
      const inPageOf = lane.createHost(page).inPage(page);
      const { fullText } = await inPageOf.capture();

      expect(await inPageOf.measureReach(refOf(fullText, '"Save"'))).toEqual({
        present: true,
        available: true,
      });
      expect(
        await page.evaluate(
          'document.querySelector("[data-ayme-exclude]").hasAttribute("data-ayme-hit-test-through")'
        )
      ).toBe(false);
    });
  });

  it("the elements a Locator matched exclude what a selector does, in the captures of the host that handed them", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      '<button>Kept</button><aside id="ignored" aria-label="Assistant"><button>Ignored</button></aside>'
    );
    const [host, other] = [lane.createHost(page), lane.createHost(page)];
    const byMatches: ElementInputs = { ignores: [{ matches: "ignore" }] };

    const bySelector = await host.inPage(page).capture({
      elements: { ignores: [{ selector: "#ignored" }] },
    });
    await host
      .inPage(page)
      .match(page.getByRole("complementary", { name: "Assistant" }), "ignore");
    const byLocator = await host.inPage(page).capture({ elements: byMatches });
    const byAnotherHost = await other
      .inPage(page)
      .capture({ elements: byMatches });

    expect(byLocator.excludedRefs).toEqual(bySelector.excludedRefs);
    expect(bySelector.excludedRefs).toHaveLength(2);
    expect(byAnotherHost.excludedRefs).toEqual([]);
  });

  it("a later match of a key replaces the elements the one before handed, so an element added between them is left out from the capture after the later one", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      '<aside aria-label="Panel"><button>First</button></aside>'
    );
    const inPageOf = lane.createHost(page).inPage(page);
    const panels = page.getByRole("complementary", { name: "Panel" });
    const capture = async () =>
      inPageOf.capture({
        elements: { ignores: [{ matches: "ignore" }] },
      });

    await inPageOf.match(panels, "ignore");
    await page.evaluate(
      `document.body.insertAdjacentHTML("beforeend", '<aside aria-label="Panel"><button>Second</button></aside>')`
    );
    const before = await capture();
    await inPageOf.match(panels, "ignore");
    const after = await capture();

    expect(before.excludedRefs).toContain(refOf(before.fullText, '"First"'));
    expect(before.excludedRefs).not.toContain(
      refOf(before.fullText, '"Second"')
    );
    expect(after.excludedRefs).toContain(refOf(after.fullText, '"Second"'));
  });

  it("a key a host forgets keeps nothing in its captures, while its other keys and another host's same key keep their matches", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      '<aside aria-label="Panel"><button>Ignored</button></aside><button>Kept</button>'
    );
    const [host, other] = [lane.createHost(page), lane.createHost(page)];
    const panel = page.getByRole("complementary", { name: "Panel" });
    const excluded = async (of: InPageHost, key: string) =>
      (
        await of.inPage(page).capture({
          elements: { ignores: [{ matches: key }] },
        })
      ).excludedRefs;
    await host.inPage(page).match(panel, "ignore");
    await host.inPage(page).match(panel, "other");
    await other.inPage(page).match(panel, "ignore");

    await host.inPage(page).forget(["ignore"]);

    expect(await excluded(host, "ignore")).toEqual([]);
    expect(await excluded(host, "other")).toHaveLength(2);
    expect(await excluded(other, "ignore")).toHaveLength(2);
  });

  it("checks a selector as a registration does: one that does not parse is a bad selector", async () => {
    const page = await lane.newPage();
    await setBody(page, "<button>Kept</button>");
    const host = lane.createHost(page);

    expect(await host.inPage(page).checkFilter({ selector: "#ok" })).toEqual({
      kind: "ok",
    });
    expect(
      await host.inPage(page).checkFilter({ selector: "[[not a selector" })
    ).toMatchObject({ kind: "bad-selector" });
  });

  it("ayme-ref resolves ayme's refs, and Playwright's aria-ref only its own", async () => {
    const page = await lane.newPage();
    await setBody(page, "<button>First</button><button>Second</button>");
    const host = lane.createHost(page);
    const before = await host.inPage(page).capture();
    // Playwright's own snapshot sees an element ayme has not, first.
    await page.evaluate(
      `document.body.insertAdjacentHTML("afterbegin", "<button>Early</button>")`
    );
    const playwright = await page.ariaSnapshot({ mode: "ai" });
    const after = await host.inPage(page).capture();

    const ayme = refOf(after.distilledText, '"First"');
    expect(ayme).toBe(refOf(before.distilledText, '"First"'));
    expect(await page.locator(`ayme-ref=${ayme}`).textContent()).toBe("First");
    const early = refOf(playwright, '"Early"');
    expect(await page.locator(`aria-ref=${early}`).textContent()).toBe("Early");
    // The same ref names another element in each world.
    expect(await page.locator(`ayme-ref=${early}`).textContent()).not.toBe(
      "Early"
    );
    expect(refOf(after.distilledText, '"Early"')).not.toBe(early);
    expect(await page.ariaSnapshot({ mode: "ai" })).toBe(playwright);
  });

  describe("reach", () => {
    const covered =
      '<button>Save</button><div role="dialog" aria-label="Cover" style="position:fixed;inset:0"></div>';

    /** The refs a capture of the page's body gave, by what its line names. */
    async function reachPage(html: string) {
      const page = await lane.newPage();
      await setBody(page, html);
      const inPageOf = lane.createHost(page).inPage(page);
      const { fullText } = await inPageOf.capture();
      return { page, inPageOf, ref: (name: string) => refOf(fullText, name) };
    }

    it("a button nothing covers is present and available", async () => {
      const { inPageOf, ref } = await reachPage("<button>Save</button>");

      expect(await inPageOf.measureReach(ref('"Save"'))).toEqual({
        present: true,
        available: true,
      });
    });

    it("a button covered by an overlay is unavailable, and the overlay's role and name say what is in the way", async () => {
      const { inPageOf, ref } = await reachPage(covered);

      expect(await inPageOf.measureReach(ref('"Save"'))).toEqual({
        present: true,
        available: false,
        inTheWay: 'dialog "Cover"',
      });
    });

    it("an element nothing lays out any more is absent", async () => {
      const { page, inPageOf, ref } = await reachPage("<button>Gone</button>");
      await page.evaluate(
        `document.querySelector("button").style.display = "none"`
      );

      expect(await inPageOf.measureReach(ref('"Gone"'))).toEqual({
        present: false,
        available: false,
      });
    });

    it("what is in the way is the nearest from the hit up to what holds the element with a role, by its role and name", async () => {
      const { inPageOf, ref } = await reachPage(
        '<button>Save</button><nav aria-label="Menu" style="position:fixed;inset:0"><div style="height:100%"><span style="display:block;height:100%"></span></div></nav>'
      );

      expect(await inPageOf.measureReach(ref('"Save"'))).toEqual({
        present: true,
        available: false,
        inTheWay: 'navigation "Menu"',
      });
    });

    it("what is in the way goes unnamed when nothing from the hit up has a role but generic", async () => {
      const { inPageOf, ref } = await reachPage(
        '<button>Save</button><div style="position:fixed;inset:0"><span style="display:block;height:100%"></span></div>'
      );

      expect(await inPageOf.measureReach(ref('"Save"'))).toEqual({
        present: true,
        available: false,
      });
    });

    it("what is in the way is named as Playwright's snapshot prints it: its name quoted, and left out past 900 characters", async () => {
      const { page, inPageOf, ref } = await reachPage(
        `<button>Save</button><div id="cover" role="dialog" aria-label='Delete "Draft"' style="position:fixed;inset:0"></div>`
      );

      expect(await inPageOf.measureReach(ref('"Save"'))).toMatchObject({
        inTheWay: 'dialog "Delete \\"Draft\\""',
      });
      await page.evaluate(
        `document.querySelector("#cover").setAttribute("aria-label", "x".repeat(901))`
      );
      expect(await inPageOf.measureReach(ref('"Save"'))).toMatchObject({
        inTheWay: "dialog",
      });
    });

    it("an open native modal in an excluded subtree blocks, unnamed", async () => {
      const { page, inPageOf, ref } = await reachPage(
        '<button>Behind</button><dialog data-ayme-exclude aria-label="Private"><button>Inside</button></dialog>'
      );
      await page.evaluate(`document.querySelector("dialog").showModal()`);

      expect(await inPageOf.measureReach(ref('"Behind"'))).toEqual({
        present: true,
        available: false,
      });
    });

    it("what is in the way with no name is named by its role alone", async () => {
      const { inPageOf, ref } = await reachPage(
        '<button>Save</button><div role="dialog" style="position:fixed;inset:0"></div>'
      );

      expect(await inPageOf.measureReach(ref('"Save"'))).toEqual({
        present: true,
        available: false,
        inTheWay: "dialog",
      });
    });

    it("an open native modal blocks an element outside it, named by its role and name", async () => {
      const { page, inPageOf, ref } = await reachPage(
        '<button>Behind</button><dialog aria-label="Modal"><button>Inside</button></dialog>'
      );
      await page.evaluate(`document.querySelector("dialog").showModal()`);

      expect(await inPageOf.measureReach(ref('"Behind"'))).toEqual({
        present: true,
        available: false,
        inTheWay: 'dialog "Modal"',
      });
    });

    it("an inert ancestor blocks its content, named by its role and name", async () => {
      const { inPageOf, ref } = await reachPage(
        '<section inert aria-label="Frozen"><button>Stuck</button></section>'
      );

      expect(await inPageOf.measureReach(ref('"Stuck"'))).toEqual({
        present: true,
        available: false,
        inTheWay: 'region "Frozen"',
      });
    });

    it("a blocker with no role but generic still blocks, unnamed", async () => {
      const { inPageOf, ref } = await reachPage(
        "<div inert><button>Stuck</button></div>"
      );

      expect(await inPageOf.measureReach(ref('"Stuck"'))).toEqual({
        present: true,
        available: false,
      });
    });

    it("at call time the element is scrolled into view first, and an overlay over the place it lands is found", async () => {
      const { inPageOf, ref } = await reachPage(
        '<div style="height:3000px"></div><button>Far</button><div role="dialog" aria-label="Cover" style="position:fixed;inset:0"></div>'
      );

      expect(
        await inPageOf.measureReach(ref('"Far"'), { atCall: true })
      ).toEqual({
        present: true,
        available: false,
        inTheWay: 'dialog "Cover"',
      });
    });

    /** 40 rows of 30px, "Target" the one at `index`. */
    const rowsWithTarget = (index: number) =>
      Array.from(
        { length: 40 },
        (_, row) =>
          `<div style="height:30px"><button style="height:20px">${row === index ? "Target" : `Row ${row}`}</button></div>`
      ).join("");
    const bar = (style: string) =>
      `<div role="region" aria-label="Bar" style="height:40px;background:white;${style}"></div>`;

    // Fixed, so that no scroll of the page itself moves it, and low enough for
    // the 150px of a Lite frame.
    const panel = (content: string) =>
      `<div id="panel" style="position:fixed;inset:0 0 auto 0;height:120px;overflow:auto">${content}</div>`;

    // Playwright's click passes on each of these pages, on its retry. Its order
    // of scroll alignments is not public API, so its own click is the check.
    it.each([
      [
        "a fixed footer",
        `${panel(rowsWithTarget(3))}${bar("position:fixed;top:80px;left:0;right:0")}`,
        0,
      ],
      [
        "a stuck sticky footer",
        panel(rowsWithTarget(3) + bar("position:sticky;bottom:0")),
        0,
      ],
      [
        "a fixed footer that leaves only the top bare",
        `${panel(rowsWithTarget(3))}${bar("position:fixed;top:30px;left:0;right:0;height:90px")}`,
        0,
      ],
      [
        "a stuck sticky header",
        panel(bar("position:sticky;top:0") + rowsWithTarget(9)),
        300,
      ],
      [
        "a fixed footer, in a panel that scrolls smoothly,",
        `<style>#panel { scroll-behavior: smooth }</style>${panel(rowsWithTarget(3))}${bar("position:fixed;top:80px;left:0;right:0")}`,
        0,
      ],
      [
        "a fixed footer, in a sticky row that is not stuck yet,",
        `<style>#panel > :nth-child(4) { position: sticky; top: 0 }</style>${panel(rowsWithTarget(3))}${bar("position:fixed;top:80px;left:0;right:0")}`,
        0,
      ],
      [
        "a stuck sticky first column",
        panel(
          `<div style="display:flex;width:3000px">${bar("position:sticky;left:0;width:100px;flex:none")}<button style="margin-left:300px;width:60px;flex:none">Target</button></div>`
        ),
        0,
        360,
      ],
    ])(
      "at call time an element under %s is scrolled out from under it, to where a click scrolls it",
      async (_cover, html, top, left = 0) => {
        const { page, inPageOf, ref } = await reachPage(html);
        const scrollBack = () =>
          page.evaluate(
            `document.querySelector("#panel").scrollTo({ top: ${top}, left: ${left}, behavior: "instant" })`
          );
        const scrolledTo = () =>
          page.evaluate(
            `(({ scrollTop, scrollLeft }) => ({ scrollTop, scrollLeft }))(document.querySelector("#panel"))`
          );
        await scrollBack();

        expect(
          await inPageOf.measureReach(ref('"Target"'), { atCall: true })
        ).toEqual({ present: true, available: true });
        const measuredAt = await scrolledTo();
        await scrollBack();
        await page.getByRole("button", { name: "Target" }).click();
        expect(measuredAt).toEqual(await scrolledTo());
      }
    );

    it("at call time an element no scroll brings out from under a cover is unavailable, the cover named", async () => {
      const { page, inPageOf, ref } = await reachPage(
        `${panel(rowsWithTarget(39))}${bar("position:fixed;top:80px;left:0;right:0")}`
      );
      await page.evaluate(`document.querySelector("#panel").scrollTop = 9999`);

      expect(
        await inPageOf.measureReach(ref('"Target"'), { atCall: true })
      ).toEqual({
        present: true,
        available: false,
        inTheWay: 'region "Bar"',
      });
    });
  });
  describe("highlights", () => {
    const style = { outline: "2px dashed rgb(217, 164, 65)" };

    it("a locator's highlight draws a box over its element and its disposable clears it", async () => {
      const page = await lane.newPage();
      await setBody(page, "<button>First</button><button>Second</button>");
      const host = lane.createHost(page);
      const { fullText } = await host.inPage(page).capture();

      const highlight = await page
        .locator(`ayme-ref=${refOf(fullText, '"Second"')}`)
        .highlight({ style });

      const second = await page
        .getByRole("button", { name: "Second" })
        .boundingBox();
      await expect
        .poll(() => highlightBoxes(page))
        .toEqual([
          {
            outlineStyle: "dashed",
            outlineColor: "rgb(217, 164, 65)",
            bounds: expect.objectContaining({ x: second!.x, y: second!.y }),
            shown: true,
          },
        ]);
      await highlight.dispose();
      await expect.poll(() => highlightBoxes(page)).toEqual([]);
    });

    it("the app's DOM gains no attribute while an element is highlighted, and page.hideHighlight clears it", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        "<main><button>Save</button><input aria-label='Title'></main>"
      );
      const host = lane.createHost(page);
      const { fullText } = await host.inPage(page).capture();
      const before = await appAttributes(page);

      await page
        .locator(`ayme-ref=${refOf(fullText, '"Save"')}`)
        .highlight({ style });
      await page
        .locator(`ayme-ref=${refOf(fullText, '"Title"')}`)
        .highlight({ style: { outline: "3px solid red" } });

      await expect
        .poll(async () => (await highlightBoxes(page)).length)
        .toBe(2);
      expect(await appAttributes(page)).toEqual(before);
      await page.hideHighlight();
      await expect.poll(() => highlightBoxes(page)).toEqual([]);
      expect(await appAttributes(page)).toEqual(before);
    });
  });

  it("an action answers once the activity it set off has gone quiet", async () => {
    const page = await lane.newPage();
    await setBody(page, '<button>Add</button><ul aria-label="Items"></ul>');
    // One item every 100 ms, the last 500 ms after the click: each extends
    // the quiet window the Settled Page waits for.
    await page.evaluate(`document.querySelector("button").addEventListener("click", () => {
      for (let item = 1; item <= 5; item += 1)
        setTimeout(() => document.querySelector("ul").insertAdjacentHTML("beforeend", "<li>Item " + item + "</li>"), item * 100);
    })`);
    const host = lane.createHost(page);

    const action = await host.inPage(page).begin();
    const outcome = await action.perform(async () => {
      await page.locator("button").click();
      return "clicked";
    });

    expect(action.document).toBe((await host.inPage(page).bound()).document);
    expect(outcome).toEqual({
      kind: "settled",
      result: "clicked",
      stable: true,
    });
    expect(await page.locator("li").count()).toBe(5);
  });

  it("an action whose perform throws answers the error once the page settled after it", async () => {
    const page = await lane.newPage();
    await setBody(page, "<main><h1>Saving</h1></main>");
    const host = lane.createHost(page);
    const failure = new Error("Save failed.");

    const action = await host.inPage(page).begin();
    const outcome = await action.perform(async () => {
      await page.evaluate(
        `setTimeout(() => document.querySelector("main").insertAdjacentHTML("beforeend", "<p>Not saved</p>"), 100)`
      );
      throw failure;
    });

    expect(outcome).toEqual({ kind: "threw", error: failure, stable: true });
    expect(await page.locator("p").textContent()).toBe("Not saved");
  });

  it("an action that starts a full load answers the load, and the next capture is of a new document", async () => {
    const page = await lane.newPage();
    await setBody(page, "<p>Staying</p><button>Reload</button>");
    await page.evaluate(`document.querySelector("button").addEventListener("click", () => {
      document.querySelector("p").textContent = "Leaving";
      location.reload();
    })`);
    const url = page.url();
    const host = lane.createHost(page);
    const next = lane.nextDocument(page);
    // The action answers the load before the next document commits.
    let answered!: () => void;
    await lane.holdNextLoad(
      page,
      new Promise<void>((resolve) => (answered = resolve))
    );

    const action = await host.inPage(page).begin();
    const outcome = await action.perform(() => page.locator("button").click());
    answered();

    expect(outcome).toEqual({ kind: "loading", url });
    const nextPage = await next;
    const capture = await lane.createHost(nextPage).inPage(nextPage).capture();
    expect(capture.document).not.toBe(action.document);
  });

  it("an action whose full load is not held answers the load", async () => {
    const page = await lane.newPage();
    await setBody(page, "<p>Staying</p><button>Reload</button>");
    await page.evaluate(`document.querySelector("button").addEventListener("click", () => {
      document.querySelector("p").textContent = "Leaving";
      location.reload();
    })`);
    const url = page.url();
    const host = lane.createHost(page);
    const next = lane.nextDocument(page);

    const action = await host.inPage(page).begin();
    const outcome = await action.perform(() => page.locator("button").click());
    await next;

    expect(outcome).toEqual({ kind: "loading", url });
  });

  describe("probing a Page Object Root", () => {
    it("a root that shows and nothing covers is one element, present and available, named by its ref", async () => {
      const page = await lane.newPage();
      await setBody(page, '<main><button id="save">Save</button></main>');
      const inPageOf = lane.createHost(page).inPage(page);

      const state = await inPageOf.probe(page.locator("#save"), "SavePage");

      expect(state).toEqual({
        count: 1,
        present: true,
        available: true,
        ref: expect.any(String),
      });
      expect(
        await page.locator(`ayme-ref=${state.ref}`).getAttribute("id")
      ).toBe("save");
    });

    it("a Locator that matches nothing, or several elements, has no root", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>Row</p><p>Row</p>");
      const inPageOf = lane.createHost(page).inPage(page);

      expect(await inPageOf.probe(page.locator("#none"), "A")).toEqual({
        count: 0,
        present: false,
        available: false,
      });
      expect(await inPageOf.probe(page.locator("p"), "A")).toEqual({
        count: 2,
        present: false,
        available: false,
      });
    });

    it("a root that does not show is absent, and still named by its ref", async () => {
      const page = await lane.newPage();
      await setBody(page, '<p id="hidden" style="display:none">Hidden</p>');
      const inPageOf = lane.createHost(page).inPage(page);

      const state = await inPageOf.probe(page.locator("#hidden"), "A");

      expect(state).toMatchObject({
        count: 1,
        present: false,
        available: false,
      });
      expect(state.inTheWay).toBeUndefined();
      expect(
        await page.locator(`ayme-ref=${state.ref}`).getAttribute("id")
      ).toBe("hidden");
    });

    it("a root a click would not reach is present and unavailable, and names what is in the way", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        '<button id="save">Save</button><div id="cover" role="dialog" aria-label="Cover" style="position:fixed;inset:0"></div>'
      );
      const inPageOf = lane.createHost(page).inPage(page);

      const state = await inPageOf.probe(page.locator("#save"), "SavePage");

      expect(state).toMatchObject({
        present: true,
        available: false,
        inTheWay: 'dialog "Cover"',
      });
    });

    it("probing installs the module in a document that has none, and measures nothing it scrolls", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        '<div style="height:3000px"></div><button id="far">Far</button>'
      );
      const inPageOf = lane.createHost(page).inPage(page);

      const state = await inPageOf.probe(page.locator("#far"), "FarPage");

      expect(state).toMatchObject({ count: 1, present: true, available: true });
      expect(await page.evaluate("window.scrollY")).toBe(0);
    });

    it("a probe outside a probe run labels nothing in the captures", async () => {
      const page = await lane.newPage();
      await setBody(page, '<div role="none" id="a"><button>One</button></div>');
      const inPageOf = lane.createHost(page).inPage(page);

      await inPageOf.probe(page.locator("#a"), "ListPage");

      expect((await inPageOf.capture()).roots).toEqual([]);
    });

    it("a root a click would not reach is still marked, and a root that does not show is left out of the captures", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        '<div id="a" role="region" aria-label="Shown"><button>One</button></div><div id="b" role="region" aria-label="Hidden" style="height:0"><button>Two</button></div>'
      );
      const inPageOf = lane.createHost(page).inPage(page);

      await labelling(inPageOf, page, [
        ["ShownPage", "#a"],
        ["HiddenPage", "#b"],
      ]);
      const capture = await inPageOf.capture();

      expect(capture.roots).toEqual([
        { labels: ["ShownPage"], ref: refOf(capture.fullText, "Shown") },
      ]);
      expect(capture.excludedRefs).toEqual([
        refOf(capture.fullText, "Hidden"),
        refOf(capture.fullText, '"Two"'),
      ]);
    });

    it("the labels are the ones of the latest completed run, and a run that probes no root clears them", async () => {
      const page = await lane.newPage();
      await setBody(page, '<div role="none" id="a"><button>One</button></div>');
      const inPageOf = lane.createHost(page).inPage(page);
      await labelling(inPageOf, page, [["ListPage", "#a"]]);
      expect((await inPageOf.capture()).roots).toHaveLength(1);

      await labelling(inPageOf, page, []);

      expect((await inPageOf.capture()).roots).toEqual([]);
    });

    it("a root the capture marked after a probe named it keeps the ref the probe gave", async () => {
      const page = await lane.newPage();
      await setBody(page, '<button id="save">Save</button>');
      const inPageOf = lane.createHost(page).inPage(page);
      const { ref } = await inPageOf.probe(page.locator("#save"), "SavePage");

      await inPageOf.capture();

      expect(await page.locator(`ayme-ref=${ref}`).getAttribute("id")).toBe(
        "save"
      );
    });

    it("mint names the elements a Locator matches, and the same element by the same ref", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>One</p><p>Two</p>");
      const inPageOf = lane.createHost(page).inPage(page);

      const refs = await inPageOf.mint(page.locator("p"));
      const again = await inPageOf.mint(page.locator("p").last());

      expect(refs).toHaveLength(2);
      expect(again).toEqual([refs[1]]);
      expect(await inPageOf.mint(page.locator("#none"))).toEqual([]);
    });

    it("currentRefs() names each ref's element by the ref it has now: the capture's mark after a probe named it first, and nothing for an element that left", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        '<button id="b">Save</button><div id="plain">x</div>'
      );
      const inPageOf = lane.createHost(page).inPage(page);
      // Named before any capture marked it: a synthetic ref.
      const [first] = await inPageOf.mint(page.locator("#b"));
      const [plain] = await inPageOf.mint(page.locator("#plain"));
      const { fullText, renamed } = await inPageOf.capture();
      const marked = refOf(fullText, '"Save"');

      expect(marked).not.toBe(first);
      // The capture says which mark replaced the ref the probe gave.
      expect(renamed).toMatchObject({ [first!]: marked });
      const now = await inPageOf.currentRefs([first!, marked, plain!, "e999"]);
      // The capture marked the other element too: its mark replaces the probe's.
      expect(now).toEqual([
        marked,
        marked,
        expect.stringMatching(/^e\d+$/),
        undefined,
      ]);
      expect(now[2]).not.toBe(plain);

      await page.evaluate('document.querySelector("#b").remove()');
      expect(await inPageOf.currentRefs([first!, plain!])).toEqual([
        undefined,
        now[2],
      ]);
    });
  });

  describe("element keys", () => {
    it("elementKeys() gives an element a key it keeps however often a capture renames it, and keyedRefs() answers the ref it has now, and nothing once it left", async () => {
      const page = await lane.newPage();
      await setBody(page, '<button id="b" aria-label="Name">x</button>');
      const inPageOf = lane.createHost(page).inPage(page);
      const [first] = await inPageOf.mint(page.locator("#b"));
      const [keyed] = await inPageOf.elementKeys([first!]);
      expect(keyed).toEqual({ key: expect.any(String), ref: first });

      // More renames than the refs an element keeps.
      let ref = first!;
      for (let count = 0; count < 20; count += 1) {
        await page.evaluate(
          `document.querySelector("#b").setAttribute("aria-label", "Name ${count}")`
        );
        ref = refOf((await inPageOf.capture()).fullText, `"Name ${count}"`);
      }

      expect(await inPageOf.keyedRefs([keyed!.key])).toEqual([ref]);
      expect(await inPageOf.elementKeys([ref, "e999"])).toEqual([
        { key: keyed!.key, ref },
        undefined,
      ]);
      // The key is no ref: no capture prints it, and it acts on nothing.
      expect((await inPageOf.capture()).fullText).not.toContain(keyed!.key);

      await page.evaluate('document.querySelector("#b").remove()');
      expect(await inPageOf.keyedRefs([keyed!.key])).toEqual([undefined]);
      expect(await inPageOf.elementKeys([ref])).toEqual([undefined]);
    });

    it("two hosts on one document get one key for one element, and another element another", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>One</p><p>Two</p>");
      const [one, other] = [lane.createHost(page), lane.createHost(page)];
      const refs = await one.inPage(page).mint(page.locator("p"));

      const keys = await one.inPage(page).elementKeys(refs);

      expect(await other.inPage(page).elementKeys(refs)).toEqual(keys);
      expect(keys[0]!.key).not.toBe(keys[1]!.key);
      expect(
        await other.inPage(page).keyedRefs(keys.map((keyed) => keyed!.key))
      ).toEqual(refs);
    });

    it("a key names no element moved into another document, though it stays connected there", async () => {
      const page = await lane.newPage();
      await setBody(page, '<button id="b">Save</button><iframe></iframe>');
      const inPageOf = lane.createHost(page).inPage(page);
      const [ref] = await inPageOf.mint(page.locator("#b"));
      const [keyed] = await inPageOf.elementKeys([ref!]);

      await page.evaluate(
        'document.querySelector("iframe").contentDocument.body.append(document.querySelector("#b"))'
      );

      expect(await inPageOf.keyedRefs([keyed!.key])).toEqual([undefined]);
      expect(await inPageOf.elementKeys([ref!])).toEqual([undefined]);
    });

    it.runIf(lane.hostsOutliveLoads)(
      "a key names no element of the next document, though that document gives its element the same ref",
      async () => {
        const page = await lane.newPage();
        await setBody(page, '<button id="b">Save</button>');
        const inPageOf = lane.createHost(page).inPage(page);
        const [ref] = await inPageOf.mint(page.locator("#b"));
        const [keyed] = await inPageOf.elementKeys([ref!]);

        const next = await lane.reload(page);
        await setBody(next, '<button id="b">Save</button>');
        const [again] = await inPageOf.mint(next.locator("#b"));

        expect(again).toBe(ref);
        expect(await inPageOf.keyedRefs([keyed!.key])).toEqual([undefined]);
        expect((await inPageOf.elementKeys([again!]))[0]!.key).not.toBe(
          keyed!.key
        );
      }
    );
  });

  describe("watching the page", () => {
    it("names the element it matched by a ref it gave before, though the ref has changed since", async () => {
      const page = await lane.newPage();
      await setBody(page, '<button id="save">Save</button><p id="other">x</p>');
      const inPageOf = lane.createHost(page).inPage(page);
      const { ref } = await inPageOf.probe(page.locator("#save"), "SavePage");
      // A capture marks the button, which then has a ref of its own.
      const { fullText } = await inPageOf.capture();

      expect(refOf(fullText, '"Save"')).not.toBe(ref);
      expect(await inPageOf.names(page.locator("#save"), ref!)).toBe(true);
      expect(await inPageOf.names(page.locator("#other"), ref!)).toBe(false);
      expect(await inPageOf.names(page.locator("button, p"), ref!)).toBe(false);
    });

    it("refresh makes a probe run due for a change the page did not make", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>One</p>");
      const inPageOf = lane.createHost(page).inPage(page);
      const log: string[] = [];
      const stop = inPageOf.watch(async () => {
        log.push("run");
      });
      await inPageOf.probed();
      expect(log).toEqual(["run"]);

      inPageOf.refresh();
      await inPageOf.probed();

      expect(log).toEqual(["run", "run"]);
      stop();
      inPageOf.refresh();
      await inPageOf.probed();
      expect(log).toEqual(["run", "run"]);
    });

    /** A watch whose runs a test records, each as the instants it began and ended. */
    function recorder(
      inPageOf: InPage,
      during: () => Promise<void> = async () => {}
    ) {
      const log: string[] = [];
      let running = 0;
      let overlapped = false;
      const stop = inPageOf.watch(async () => {
        running += 1;
        overlapped ||= running > 1;
        log.push("begin");
        await during();
        log.push("end");
        running -= 1;
      });
      return { log, stop, overlapped: () => overlapped };
    }

    it("probes now, and again after the page changes", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>One</p>");
      const inPageOf = lane.createHost(page).inPage(page);
      const { log, stop } = recorder(inPageOf);

      await inPageOf.probed();
      expect(log).toEqual(["begin", "end"]);
      await setBody(page, "<p>Two</p>");
      await expect.poll(() => log.length).toBe(4);
      await inPageOf.probed();

      expect(log).toEqual(["begin", "end", "begin", "end"]);
      stop();
    });

    it("follows layout and scroll as well as the DOM", async () => {
      const page = await lane.newPage();
      await setBody(page, '<div style="height:3000px"></div>');
      const inPageOf = lane.createHost(page).inPage(page);
      const { log, stop } = recorder(inPageOf);
      await inPageOf.probed();

      await page.evaluate("window.scrollTo(0, 500)");

      await expect.poll(() => log.length).toBe(4);
      stop();
    });

    it("runs one at a time, and the changes made during a run are one follow-up", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>One</p>");
      const inPageOf = lane.createHost(page).inPage(page);
      let release = () => {};
      let gate = new Promise<void>((resolve) => (release = resolve));
      const { log, stop, overlapped } = recorder(inPageOf, () => gate);
      await expect.poll(() => log.length).toBe(1);

      for (const text of ["Two", "Three", "Four"]) {
        await setBody(page, `<p>${text}</p>`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      gate = Promise.resolve();
      release();
      await expect.poll(() => log.length).toBe(4);
      await inPageOf.probed();

      expect(log).toEqual(["begin", "end", "begin", "end"]);
      expect(overlapped()).toBe(false);
      stop();
    });

    it("probed settles a change made in the same task, awaiting at most one follow-up", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>One</p>");
      const inPageOf = lane.createHost(page).inPage(page);
      const { log, stop } = recorder(inPageOf);
      await inPageOf.probed();
      log.length = 0;

      await setBody(page, "<p>Two</p>");
      await inPageOf.probed();

      expect(log).toEqual(["begin", "end"]);
      stop();
    });

    it("probed resolves at once when nothing watches, and rejects with what a run failed with", async () => {
      const page = await lane.newPage();
      const inPageOf = lane.createHost(page).inPage(page);
      await inPageOf.probed();

      const stop = inPageOf.watch(async () => {
        throw new Error("unreadable");
      });

      await expect(inPageOf.probed()).rejects.toThrow("unreadable");
      stop();
    });

    it("a second watch of one Page throws, and a watch can start again once stopped", async () => {
      const page = await lane.newPage();
      const inPageOf = lane.createHost(page).inPage(page);
      const stop = inPageOf.watch(async () => {});

      expect(() => inPageOf.watch(async () => {})).toThrow(/watched already/);
      stop();
      const again = inPageOf.watch(async () => {});
      again();
    });

    it("stops: the signal aborts and no run begins after", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>One</p>");
      const inPageOf = lane.createHost(page).inPage(page);
      let signal: AbortSignal | undefined;
      const log: string[] = [];
      const stop = inPageOf.watch(async (given) => {
        signal = given;
        log.push("run");
      });
      await inPageOf.probed();

      stop();
      await setBody(page, "<p>Two</p>");
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(signal?.aborted).toBe(true);
      expect(log).toEqual(["run"]);
    });

    it.runIf(lane.hostsOutliveLoads)(
      "follows the page across a full load, probing the next document",
      async () => {
        const page = await lane.newPage();
        const inPageOf = lane.createHost(page).inPage(page);
        const documents: string[] = [];
        const stop = inPageOf.watch(async () => {
          documents.push((await inPageOf.bound()).document);
        });
        await inPageOf.probed();

        await lane.reload(page);
        await expect.poll(() => documents.length).toBe(2);

        expect(documents[1]).not.toBe(documents[0]);
        stop();
      }
    );

    it.runIf(lane.hostsOutliveLoads)(
      "a load during a probe run arms watching the next document, which then follows its changes",
      async () => {
        const page = await lane.newPage();
        const inPageOf = lane.createHost(page).inPage(page);
        let runs = 0;
        let next: Page | undefined;
        const stop = inPageOf.watch(async () => {
          runs += 1;
          // The first run is still going when the next document loads.
          if (runs === 1) next = await lane.reload(page);
        });
        // A longer wait than the default: the reload is slow on a loaded machine.
        await expect.poll(() => runs, { timeout: 10_000 }).toBe(2);

        await setBody(next!, "<p>Changed in the next document</p>");

        await expect.poll(() => runs, { timeout: 10_000 }).toBe(3);
        stop();
      }
    );
  });

  describe("Page Objects registered against the page", () => {
    const toolName = "SettingsPage.open";
    const settingsManifest = {
      className: "SettingsPage",
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [
        {
          methodName: "open",
          toolName,
          description: "Open the settings",
          parameters: [],
        },
      ],
      components: [],
    } as const;

    /** A registry over `page`'s module holding a Page Object rooted at `#settings`. */
    function registerSettingsPage(page: Page) {
      const { ayme, createPomRegistry, inPageDriver, registerCompiledPom } =
        lane.pageObjects;
      const inPageOf = lane.createHost(page).inPage(page);
      const registry = createPomRegistry(inPageDriver(() => inPageOf));
      class SettingsPage {
        get root() {
          return page.locator("#settings");
        }
        open() {}
      }
      ayme({ root: (self: SettingsPage) => self.root })(SettingsPage);
      registerCompiledPom(SettingsPage, settingsManifest);
      const registration = registry.registerPageObject(
        SettingsPage,
        new SettingsPage()
      );
      const listed = () =>
        registry
          .listRegisteredPomTools()
          .map(({ tool, present, available }) => [
            tool.name,
            present,
            available,
          ]);
      const available = () =>
        registry.listAvailablePomTools().map((tool) => tool.name);
      return {
        inPageOf,
        registry,
        listed,
        available,
        dispose: () => {
          registration.dispose();
          registry.resetRegisteredPoms();
        },
      };
    }

    it("lists the tool only while its root is present and available, and follows the page as it changes", async () => {
      const page = await lane.newPage();
      const { listed, available, dispose } = registerSettingsPage(page);

      // No root on the page yet: listed, but neither present nor available.
      await expect.poll(listed).toEqual([[toolName, false, false]]);
      expect(available()).toEqual([]);

      await setBody(page, '<section id="settings">Settings</section>');
      await expect.poll(available).toEqual([toolName]);
      expect(listed()).toEqual([[toolName, true, true]]);

      // An overlay now covers the root: present, but a click would not reach it.
      await page.evaluate(
        `document.body.insertAdjacentHTML("beforeend", '<div id="cover" style="position:fixed;inset:0"></div>')`
      );
      await expect.poll(listed).toEqual([[toolName, true, false]]);
      expect(available()).toEqual([]);

      await page.evaluate(`document.getElementById("cover").remove()`);
      await expect.poll(available).toEqual([toolName]);

      await page.evaluate(
        `document.getElementById("settings").style.display = "none"`
      );
      await expect.poll(listed).toEqual([[toolName, false, false]]);
      expect(available()).toEqual([]);
      dispose();
    });

    it("keeps the registries of two pages apart", async () => {
      const first = await lane.newPage();
      const second = await lane.newPage();
      await setBody(first, '<section id="settings">Settings</section>');
      await setBody(second, '<section id="settings">Settings</section>');
      const registeredOnFirst = registerSettingsPage(first);
      const registeredOnSecond = registerSettingsPage(second);

      await expect.poll(registeredOnFirst.available).toEqual([toolName]);
      await expect.poll(registeredOnSecond.available).toEqual([toolName]);
      // Hiding the root on the first page changes nothing on the second.
      await first.evaluate(
        `document.getElementById("settings").style.display = "none"`
      );
      await expect.poll(registeredOnFirst.available).toEqual([]);
      expect(registeredOnSecond.available()).toEqual([toolName]);
      // Each page's module marks the roots of its own registry alone.
      await registeredOnFirst.registry.probeRegisteredPomMembers();
      await registeredOnSecond.registry.probeRegisteredPomMembers();
      expect((await registeredOnFirst.inPageOf.capture()).roots).toEqual([]);
      expect(
        (await registeredOnSecond.inPageOf.capture()).roots.map(
          ({ labels }) => labels
        )
      ).toEqual([["SettingsPage"]]);
      registeredOnFirst.dispose();
      registeredOnSecond.dispose();
    });

    it("tells its subscribers when the tools change, and marks the root in the host's captures while it is present", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        '<section id="settings" aria-label="Settings"><button>Save</button></section>'
      );
      const { inPageOf, registry, available, dispose } =
        registerSettingsPage(page);
      let heard = 0;
      registry.subscribeToRegisteredPoms(() => (heard += 1));

      await expect.poll(available).toEqual([toolName]);
      await registry.probeRegisteredPomMembers();
      const marked = await inPageOf.capture();
      expect(heard).toBeGreaterThan(0);
      expect(marked.roots).toEqual([
        { labels: ["SettingsPage"], ref: refOf(marked.fullText, "Settings") },
      ]);

      await page.evaluate(
        `document.getElementById("settings").style.display = "none"`
      );
      await expect.poll(available).toEqual([]);
      await registry.probeRegisteredPomMembers();
      expect((await inPageOf.capture()).roots).toEqual([]);
      dispose();
    });

    /**
     * The ids of the Page Objects the registry reads on the page now, over a
     * capture that holds no element: only the ids are read.
     */
    const idsOn = async (registry: ReturnType<typeof createPomRegistry>) =>
      (
        await registry.readPageObjectTree(async () => ({
          tree: { hasNode: () => false, getNode: () => null } as never,
        }))
      ).objects.map(({ id }) => id);

    it("keeps a root's id however often its name changes between two reads", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        '<section id="settings" aria-label="Settings">S</section>'
      );
      // Captured before any probe: the root is named by a capture's mark,
      // which a later rename retires, not by a synthetic ref.
      await lane.createHost(page).inPage(page).capture();
      const { inPageOf, registry, available, dispose } =
        registerSettingsPage(page);
      await expect.poll(available).toEqual([toolName]);
      expect(await idsOn(registry)).toEqual(["po1"]);

      // More renames than the refs an element keeps, with no read between.
      for (let count = 0; count < 20; count += 1) {
        await page.evaluate(
          `document.querySelector("#settings").setAttribute("aria-label", "Settings ${count}")`
        );
        await inPageOf.capture();
      }

      expect(await idsOn(registry)).toEqual(["po1"]);
      dispose();
    });

    it("never gives the id of a root that left to the element that replaces it", async () => {
      const page = await lane.newPage();
      await setBody(page, '<section id="settings">S</section>');
      const { registry, available, listed, dispose } =
        registerSettingsPage(page);
      await expect.poll(available).toEqual([toolName]);
      expect(await idsOn(registry)).toEqual(["po1"]);

      await setBody(page, "");
      await expect.poll(listed).toEqual([[toolName, false, false]]);
      expect(await idsOn(registry)).toEqual([]);
      await setBody(page, '<section id="settings">S</section>');
      await expect.poll(available).toEqual([toolName]);

      expect(await idsOn(registry)).toEqual(["po2"]);
      dispose();
    });

    it.runIf(lane.hostsOutliveLoads)(
      "gives the root of the next document an id of its own, though it has the ref the earlier root had",
      async () => {
        const page = await lane.newPage();
        await setBody(page, '<section id="settings">S</section>');
        const { registry, available, dispose } = registerSettingsPage(page);
        await expect.poll(available).toEqual([toolName]);
        expect(await idsOn(registry)).toEqual(["po1"]);

        const next = await lane.reload(page);
        await setBody(next, '<section id="settings">S</section>');
        await expect.poll(available).toEqual([toolName]);

        expect(await idsOn(registry)).toEqual(["po2"]);
        dispose();
      }
    );

    it("unregistering the last Page Object takes its root labels off the surviving DOM", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        '<section id="settings" aria-label="Settings"><button>Save</button></section>'
      );
      const { inPageOf, registry, available, dispose } =
        registerSettingsPage(page);
      await expect.poll(available).toEqual([toolName]);
      await registry.probeRegisteredPomMembers();
      expect((await inPageOf.capture()).roots).toHaveLength(1);

      dispose();

      await expect
        .poll(async () => (await inPageOf.capture()).roots)
        .toEqual([]);
    });

    it("unregistering the last Page Object leaves an absent root's subtree in the captures once it shows", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        '<section id="settings" aria-label="Settings" style="display:none"><button>Save</button></section>'
      );
      const { inPageOf, registry, listed, dispose } =
        registerSettingsPage(page);
      await expect.poll(listed).toEqual([[toolName, false, false]]);
      await registry.probeRegisteredPomMembers();
      dispose();
      // Shown now, nothing registers it.
      await page.evaluate(
        `document.getElementById("settings").style.display = ""`
      );

      const shown = await inPageOf.capture();
      expect(shown.fullText).toContain("Save");
      await expect
        .poll(async () => (await inPageOf.capture()).excludedRefs)
        .toEqual([]);
    });
  });

  describe("minting refs", () => {
    it("mint() names each element a Locator matches, minting a ref for one no capture named", async () => {
      const page = await lane.newPage();
      await setBody(page, '<button>First</button><div id="plain">x</div>');
      const inPageOf = lane.createHost(page).inPage(page);
      const { fullText } = await inPageOf.capture();

      expect(await inPageOf.mint(page.getByRole("button"))).toEqual([
        refOf(fullText, '"First"'),
      ]);
      const [minted] = await inPageOf.mint(page.locator("#plain"));
      expect(await page.locator(`ayme-ref=${minted}`).getAttribute("id")).toBe(
        "plain"
      );
      expect(await inPageOf.mint(page.locator("#none"))).toEqual([]);
    });
  });
}
