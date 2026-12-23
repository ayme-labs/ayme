import type { Locator, Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import type { InPage, InPageHost } from "../../src/in-page/host/inPage";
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

/** The ref ayme gives the one element of the page `selector` matches. */
async function refOf(inPageOf: InPage, page: Page, selector: string) {
  const refs = await inPageOf.mint(page.locator(selector));
  if (refs.length !== 1)
    throw new Error(`${selector} matches ${refs.length} elements.`);
  return refs[0]!;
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

  it("snapshots() gives each element a Locator matches as Playwright's own snapshot, with those of what an agent does not see inside it", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      '<ul><li>One<aside aria-label="Ad"></aside></li><li>Two</li><li data-ayme-exclude>Three</li></ul>'
    );
    const inPageOf = lane.createHost(page).inPage(page);
    const items = page.locator("li");
    const refs = await inPageOf.mint(items);

    const snapshots = await inPageOf.snapshots(items, {
      locator: page.locator("aside"),
    });

    expect(snapshots).toEqual([
      {
        ref: refs[0],
        yaml: expect.stringContaining("One"),
        leftOut: [expect.stringContaining('complementary "Ad"')],
        kept: [],
      },
      {
        ref: refs[1],
        yaml: expect.stringContaining("Two"),
        leftOut: [],
        kept: [],
      },
    ]);
  });

  it("snapshots() looks for what an agent does not see in open shadow roots, and in what a slot shows", async () => {
    const page = await lane.newPage();
    await setBody(page, "<main><div><p class=ad>Slotted ad</p></div></main>");
    await page.evaluate(
      `document.querySelector("div").attachShadow({ mode: "open" }).innerHTML =
        "<section aria-label=Card>Shown<p class=ad>Shadow ad</p><slot></slot></section>"`
    );
    const inPageOf = lane.createHost(page).inPage(page);
    const leftOutOf = async (selector: string) => {
      const [snapshot] = await inPageOf.snapshots(page.locator(selector), {
        selector: ".ad",
      });
      return snapshot!.leftOut.toSorted();
    };
    const ads = [
      expect.stringContaining("Shadow ad"),
      expect.stringContaining("Slotted ad"),
    ];

    expect(await leftOutOf("main")).toEqual(ads);
    expect(await leftOutOf("section")).toEqual(ads);
  });

  it("snapshots() reads a form with a field named `children`", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      '<form aria-label="Trip"><input name="children" aria-label="Children"></form>'
    );

    expect(
      await lane.createHost(page).inPage(page).snapshots(page.locator("form"))
    ).toMatchObject([{ yaml: expect.stringContaining('textbox "Children"') }]);
  });

  it("labels() names what the page renders and an agent sees", async () => {
    const page = await lane.newPage();
    await setBody(
      page,
      '<button aria-label="Save">x</button><button hidden>Gone</button><button data-ayme-exclude>Panel</button><aside>Ad</aside>'
    );
    const inPageOf = lane.createHost(page).inPage(page);
    const refs = await inPageOf.mint(page.locator("button, aside"));

    expect(await inPageOf.labels(refs, { selector: "aside" })).toEqual([
      expect.stringContaining("Save"),
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("labels() gives an element the first label or text in it that the page renders", async () => {
    const page = await lane.newPage();
    const shapes: [html: string, label: string][] = [
      ["<li>Milk <button>Delete</button></li>", "Milk"],
      ['<li><button aria-label="Delete"></button></li>', "Delete"],
      ['<li><img alt="Photo" width="9" height="9"> Milk</li>', "Photo"],
      ["<li><b hidden>Old</b><b> New\n name </b></li>", "New name"],
      ['<li aria-labelledby="a b">Text</li>', "First Second"],
      ["<li></li>", ""],
    ];
    await setBody(
      page,
      `<i id="a">First</i><i id="b">Second</i><ul>${shapes.map(([html]) => html).join("")}</ul>`
    );
    const inPageOf = lane.createHost(page).inPage(page);

    expect(
      await inPageOf.labels(await inPageOf.mint(page.locator("li")))
    ).toEqual(shapes.map(([, label]) => label));
  });

  describe("the excluded-subtree mark", () => {
    it("reach sees through a marked subtree that covers an element, and leaves the page as it was", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        `<button>Save</button><div data-ayme-exclude style="position:fixed;inset:0"><style>[data-ayme-hit-test-through], [data-ayme-hit-test-through] * { pointer-events: none !important }</style></div>`
      );
      const inPageOf = lane.createHost(page).inPage(page);

      expect(
        await inPageOf.measureReach(await refOf(inPageOf, page, "button"))
      ).toEqual({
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
    const inPageOf = lane.createHost(page).inPage(page);
    const [first] = await inPageOf.mint(page.locator("button"));
    const playwright = await page.ariaSnapshot({ mode: "ai" });

    expect(await page.locator(`ayme-ref=${first}`).textContent()).toBe("First");
    expect(await page.locator(`aria-ref=${first}`).count()).toBe(0);
    const [, second] = /"Second" \[ref=(\w+)\]/.exec(playwright)!;
    expect(await page.locator(`aria-ref=${second}`).textContent()).toBe(
      "Second"
    );
    expect(await page.locator(`ayme-ref=${second}`).count()).toBe(0);
    expect(await page.ariaSnapshot({ mode: "ai" })).toBe(playwright);
  });

  describe("reach", () => {
    const covered =
      '<button>Save</button><div role="dialog" aria-label="Cover" style="position:fixed;inset:0"></div>';

    /** A page showing `html`, and the ref of its first button. */
    async function reachPage(html: string) {
      const page = await lane.newPage();
      await setBody(page, html);
      const inPageOf = lane.createHost(page).inPage(page);
      const [ref] = await inPageOf.mint(page.locator("button"));
      return { page, inPageOf, ref: ref! };
    }

    it("a button nothing covers is present and available", async () => {
      const { inPageOf, ref } = await reachPage("<button>Save</button>");

      expect(await inPageOf.measureReach(ref)).toEqual({
        present: true,
        available: true,
      });
    });

    it("a button covered by an overlay is unavailable, and the overlay's role and name say what is in the way", async () => {
      const { inPageOf, ref } = await reachPage(covered);

      expect(await inPageOf.measureReach(ref)).toEqual({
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

      expect(await inPageOf.measureReach(ref)).toEqual({
        present: false,
        available: false,
      });
    });

    it("what is in the way is the nearest from the hit up to what holds the element with a role, by its role and name", async () => {
      const { inPageOf, ref } = await reachPage(
        '<button>Save</button><nav aria-label="Menu" style="position:fixed;inset:0"><div style="height:100%"><span style="display:block;height:100%"></span></div></nav>'
      );

      expect(await inPageOf.measureReach(ref)).toEqual({
        present: true,
        available: false,
        inTheWay: 'navigation "Menu"',
      });
    });

    it("what is in the way goes unnamed when nothing from the hit up has a role but generic", async () => {
      const { inPageOf, ref } = await reachPage(
        '<button>Save</button><div style="position:fixed;inset:0"><span style="display:block;height:100%"></span></div>'
      );

      expect(await inPageOf.measureReach(ref)).toEqual({
        present: true,
        available: false,
      });
    });

    it.each([
      '<section id="cover" style="position:fixed;inset:0"><h2>Loading</h2></section>',
      '<a id="cover" style="position:fixed;inset:0"><img alt="Spinner"></a>',
    ])(
      "what is in the way goes unnamed when only an element inside it has a role: %s",
      async (cover) => {
        const { inPageOf, ref } = await reachPage(
          `<button>Save</button>${cover}`
        );

        expect(await inPageOf.measureReach(ref)).toEqual({
          present: true,
          available: false,
        });
      }
    );

    it("an iframe in the way is named by its role", async () => {
      const { inPageOf, ref } = await reachPage(
        '<button>Save</button><iframe style="position:fixed;inset:0"></iframe>'
      );

      expect(await inPageOf.measureReach(ref)).toMatchObject({
        inTheWay: "iframe",
      });
    });

    it("what is in the way is named as Playwright's snapshot prints it: its name quoted, and left out past 900 characters", async () => {
      const { page, inPageOf, ref } = await reachPage(
        `<button>Save</button><div id="cover" role="dialog" aria-label='Delete "Draft"' style="position:fixed;inset:0"></div>`
      );

      expect(await inPageOf.measureReach(ref)).toMatchObject({
        inTheWay: 'dialog "Delete \\"Draft\\""',
      });
      // YAML quotes a line with a colon in it, and doubles its apostrophes.
      await page.evaluate(
        `document.querySelector("#cover").setAttribute("aria-label", "Can't delete: it is in use")`
      );
      expect(await inPageOf.measureReach(ref)).toMatchObject({
        inTheWay: `dialog "Can't delete: it is in use"`,
      });
      await page.evaluate(
        `document.querySelector("#cover").setAttribute("aria-label", "x".repeat(901))`
      );
      expect(await inPageOf.measureReach(ref)).toMatchObject({
        inTheWay: "dialog",
      });
    });

    it("an open native modal in an excluded subtree blocks, unnamed", async () => {
      const { page, inPageOf, ref } = await reachPage(
        '<button>Behind</button><dialog data-ayme-exclude aria-label="Private"><button>Inside</button></dialog>'
      );
      await page.evaluate(`document.querySelector("dialog").showModal()`);

      expect(await inPageOf.measureReach(ref)).toEqual({
        present: true,
        available: false,
      });
    });

    it("what is in the way with no name is named by its role alone", async () => {
      const { inPageOf, ref } = await reachPage(
        '<button>Save</button><div role="dialog" style="position:fixed;inset:0"></div>'
      );

      expect(await inPageOf.measureReach(ref)).toEqual({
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

      expect(await inPageOf.measureReach(ref)).toEqual({
        present: true,
        available: false,
        inTheWay: 'dialog "Modal"',
      });
    });

    it("an inert ancestor blocks its content, named by its role and name", async () => {
      const { inPageOf, ref } = await reachPage(
        '<section inert aria-label="Frozen"><button>Stuck</button></section>'
      );

      expect(await inPageOf.measureReach(ref)).toEqual({
        present: true,
        available: false,
        inTheWay: 'region "Frozen"',
      });
    });

    it("a blocker with no role but generic still blocks, unnamed", async () => {
      const { inPageOf, ref } = await reachPage(
        "<div inert><button>Stuck</button></div>"
      );

      expect(await inPageOf.measureReach(ref)).toEqual({
        present: true,
        available: false,
      });
    });

    it("at call time the element is scrolled into view first, and an overlay over the place it lands is found", async () => {
      const { inPageOf, ref } = await reachPage(
        '<div style="height:3000px"></div><button>Far</button><div role="dialog" aria-label="Cover" style="position:fixed;inset:0"></div>'
      );

      expect(await inPageOf.measureReach(ref, { atCall: true })).toEqual({
        present: true,
        available: false,
        inTheWay: 'dialog "Cover"',
      });
    });
  });
  describe("highlights", () => {
    const style = { outline: "2px dashed rgb(217, 164, 65)" };

    it("a locator's highlight draws a box over its element and its disposable clears it", async () => {
      const page = await lane.newPage();
      await setBody(page, "<button>First</button><button>Second</button>");
      const inPageOf = lane.createHost(page).inPage(page);

      const highlight = await page
        .locator(`ayme-ref=${await refOf(inPageOf, page, "button >> nth=1")}`)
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
      const inPageOf = lane.createHost(page).inPage(page);
      const before = await appAttributes(page);

      await page
        .locator(`ayme-ref=${await refOf(inPageOf, page, "button")}`)
        .highlight({ style });
      await page
        .locator(`ayme-ref=${await refOf(inPageOf, page, "input")}`)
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

  it("an action that starts a full load answers the load, and the next document is another one", async () => {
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
    const bound = await lane.createHost(nextPage).inPage(nextPage).bound();
    expect(bound.document).not.toBe(action.document);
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

      const state = await inPageOf.probe(page.locator("#save"));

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

      expect(await inPageOf.probe(page.locator("#none"))).toEqual({
        count: 0,
        present: false,
        available: false,
      });
      expect(await inPageOf.probe(page.locator("p"))).toEqual({
        count: 2,
        present: false,
        available: false,
      });
    });

    it("a root that does not show is absent, and still named by its ref", async () => {
      const page = await lane.newPage();
      await setBody(page, '<p id="hidden" style="display:none">Hidden</p>');
      const inPageOf = lane.createHost(page).inPage(page);

      const state = await inPageOf.probe(page.locator("#hidden"));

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

      const state = await inPageOf.probe(page.locator("#save"));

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

      const state = await inPageOf.probe(page.locator("#far"));

      expect(state).toMatchObject({ count: 1, present: true, available: true });
      expect(await page.evaluate("window.scrollY")).toBe(0);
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
  });

  describe("element keys", () => {
    it("elementKeys() gives an element a key of its own, and keyedRefs() answers the ref of a key's element, and nothing once it left", async () => {
      const page = await lane.newPage();
      await setBody(page, '<button id="b" aria-label="Name">x</button>');
      const inPageOf = lane.createHost(page).inPage(page);
      const [first] = await inPageOf.mint(page.locator("#b"));
      const [key] = await inPageOf.elementKeys([first!]);
      expect(key).toEqual(expect.any(String));

      expect(await inPageOf.keyedRefs([key!])).toEqual([first]);
      expect(await inPageOf.elementKeys([first!, "s_999"])).toEqual([
        key,
        undefined,
      ]);

      await page.evaluate('document.querySelector("#b").remove()');
      expect(await inPageOf.keyedRefs([key!])).toEqual([undefined]);
      expect(await inPageOf.elementKeys([first!])).toEqual([undefined]);
    });

    it("two hosts on one document get one key for one element, and another element another", async () => {
      const page = await lane.newPage();
      await setBody(page, "<p>One</p><p>Two</p>");
      const [one, other] = [lane.createHost(page), lane.createHost(page)];
      const refs = await one.inPage(page).mint(page.locator("p"));

      const keys = await one.inPage(page).elementKeys(refs);

      expect(await other.inPage(page).elementKeys(refs)).toEqual(keys);
      expect(keys[0]).not.toBe(keys[1]);
      expect(
        await other.inPage(page).keyedRefs(keys.map((key) => key!))
      ).toEqual(refs);
    });

    it("a key names no element moved into another document, though it stays connected there", async () => {
      const page = await lane.newPage();
      await setBody(page, '<button id="b">Save</button><iframe></iframe>');
      const inPageOf = lane.createHost(page).inPage(page);
      const [ref] = await inPageOf.mint(page.locator("#b"));
      const [key] = await inPageOf.elementKeys([ref!]);

      await page.evaluate(
        'document.querySelector("iframe").contentDocument.body.append(document.querySelector("#b"))'
      );

      expect(await inPageOf.keyedRefs([key!])).toEqual([undefined]);
      expect(await inPageOf.elementKeys([ref!])).toEqual([undefined]);
    });

    it.runIf(lane.hostsOutliveLoads)(
      "a key names no element of the next document, though that document gives its element the same ref",
      async () => {
        const page = await lane.newPage();
        await setBody(page, '<button id="b">Save</button>');
        const inPageOf = lane.createHost(page).inPage(page);
        const [ref] = await inPageOf.mint(page.locator("#b"));
        const [key] = await inPageOf.elementKeys([ref!]);

        const next = await lane.reload(page);
        await setBody(next, '<button id="b">Save</button>');
        const [again] = await inPageOf.mint(next.locator("#b"));

        expect(again).toBe(ref);
        expect(await inPageOf.keyedRefs([key!])).toEqual([undefined]);
        expect((await inPageOf.elementKeys([again!]))[0]).not.toBe(key!);
      }
    );
  });

  describe("watching the page", () => {
    it("tells whether a ref names the one element a Locator matches", async () => {
      const page = await lane.newPage();
      await setBody(page, '<button id="save">Save</button><p id="other">x</p>');
      const inPageOf = lane.createHost(page).inPage(page);
      const { ref } = await inPageOf.probe(page.locator("#save"));

      expect(await inPageOf.names(page.locator("#save"), ref!)).toBe(true);
      expect(await inPageOf.names(page.locator("#other"), ref!)).toBe(false);
      expect(await inPageOf.names(page.locator("button, p"), ref!)).toBe(false);
    });

    it("keeps the roots a watch finds apart from those of the watch before it, whose last run is still probing", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        `<style>nav { position: fixed; left: -500px; width: 200px }</style>
         <main>App
           <nav id="old" aria-label="Old"><a href="/">Home</a></nav>
           <nav id="menu" aria-label="Menu"><a href="/">Home</a></nav>
         </main>`
      );
      const inPageOf = lane.createHost(page).inPage(page);
      /** A probe that says when it has begun, and ends when it is let. */
      const held = (then: (signal: AbortSignal) => Promise<unknown>) => {
        const begun = Promise.withResolvers<void>();
        const end = Promise.withResolvers<void>();
        const probe = async (signal: AbortSignal) => {
          begun.resolve();
          await end.promise;
          await then(signal);
        };
        return { probe, begun: begun.promise, end: end.resolve };
      };
      const ended = Promise.withResolvers<void>();
      const before = held(async (signal) => {
        await inPageOf.probe(page.locator("#old"), signal);
        ended.resolve();
      });
      const after = held((signal) =>
        inPageOf.probe(page.locator("#menu"), signal)
      );
      const stopBefore = inPageOf.watch(before.probe);
      await before.begun;
      stopBefore();
      const stop = inPageOf.watch(after.probe);
      await after.begun;

      before.end();
      await ended.promise;
      await page.evaluate("undefined");
      after.end();
      await inPageOf.probed();

      const [main] = await inPageOf.snapshots(page.locator("main"));
      expect(main!.leftOut).toEqual([expect.stringContaining('"Menu"')]);
      stop();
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

    it("names what covers many roots once a run, and again in the next", async () => {
      const page = await lane.newPage();
      await setBody(
        page,
        `<button>One</button><button>Two</button>
         <div role="dialog" aria-label="Cover" style="position:fixed;inset:0;background:white">Wait</div>`
      );
      const inPageOf = lane.createHost(page).inPage(page);
      const snapshots = vi.spyOn(
        Object.getPrototypeOf(page.locator("body")) as Locator,
        "ariaSnapshot"
      );
      const named: (string | undefined)[] = [];
      const stop = inPageOf.watch(async (signal) => {
        for (const name of ["One", "Two"]) {
          const button = page.locator("button", { hasText: name });
          named.push((await inPageOf.probe(button, signal)).inTheWay);
        }
      });

      await inPageOf.probed();
      expect(named).toEqual(['dialog "Cover"', 'dialog "Cover"']);
      expect(snapshots).toHaveBeenCalledTimes(1);

      await page
        .locator("[role=dialog]")
        .evaluate((dialog) => dialog.setAttribute("aria-label", "Saving"));
      await expect.poll(() => named.length).toBe(4);
      expect(named.slice(2)).toEqual(['dialog "Saving"', 'dialog "Saving"']);
      stop();
      snapshots.mockRestore();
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
      registeredOnFirst.dispose();
      registeredOnSecond.dispose();
    });

    /** The ids of the Page Objects the registry reads on the page now. */
    const idsOn = async (registry: ReturnType<typeof createPomRegistry>) =>
      (await registry.readPageObjectTree()).objects.map(({ id }) => id);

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
  });
}
