import { ayme } from "@ayme-dev/ayme";
import { expect, type Locator, type Screen } from "e2e";

import type { On, Tab } from "../tab";

// The Inspector's Page Objects on e2e's `screen`, for the e2e suite: copies
// of the parts of `@ayme-dev/inspector/testing` the suite uses, which that
// entry writes on Playwright. e2e's web engine reads the Inspector's closed
// shadow root itself, so they need no selector engine. Each takes the `Tab`
// it lives in, and hands out locators as `On`, which bring that tab forward.
// Where the Playwright Page Objects step through CSS, these query by role,
// name or label, and fall back to `Tab.css` only where nothing else tells
// the parts apart.
//
// The ayme decorators make some of their methods Page Object Tools for the
// Page Object study's third arm (`packages/e2e-tools`); this suite calls the
// methods directly, and the decorators change nothing it sees. The tools are
// the actions this suite takes on the panel, one per call. Where the suite
// clicks or picks on a member, as `card.runButton.click()`, or acts on a part
// it reaches by an argument, as `card.refField("target").open()`, a method
// of the holder does the same one call (`pressRun`, `openChooser`), so it can
// be a tool too; reads need none.

export type LensName = "Page" | "Model" | "Tools";

/** The Page lens's two trees, as its switch names them. */
export type PageTreeName = "Page Objects" | "Page Structure";

/** `text` as a pattern that matches it literally. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where a part is on its tab's screen. */
type Root = (screen: Screen) => Locator;

/** A part of the Inspector, anchored at its root on one tab. */
@ayme({ root: (self: Part) => Part.rootOf(self) })
abstract class Part {
  constructor(
    protected readonly tab: Tab,
    protected readonly root: Root
  ) {}

  /**
   * The part's root on its tab's screen, for ayme's root rule (the rules
   * read without bringing the tab forward: `Tab.screenInFront`). ayme types
   * the rule for Playwright's Locator; e2e's has what the rule is asked for.
   */
  static rootOf(part: Part) {
    return part.root(part.tab.screenInFront()) as never;
  }

  /** Whether `query` finds a visible element in the part, for a presence rule. */
  static shows(part: Part, query: (root: Locator) => Locator) {
    return query(part.root(part.tab.screenInFront())).isVisible();
  }

  /** Whether `lens` is the one the navigator shows, for a lens's presence rule. */
  static lensShown(part: Part, lens: LensName): Promise<boolean> {
    return Part.shows(part, (root) =>
      root
        .getByRole("group", "Lens")
        .getByRole("button", { name: lens, pressed: true })
    );
  }

  /** Whether the navigator shows a tree by its name, for a tree's presence rule. */
  static treeShown(part: Part, name: string): Promise<boolean> {
    return Part.shows(part, (root) => root.getByRole("tree", name));
  }

  /** A locator inside this part. */
  protected on(query: (root: Locator) => Locator): On {
    return this.tab.on((screen) => query(this.root(screen)));
  }

  /** A part inside this one. */
  protected inside(query: (root: Locator) => Locator): Root {
    return (screen) => query(this.root(screen));
  }
}

const panelOf: Root = (screen) => screen.getByRole("complementary", "ayme");

/**
 * The text of every element `selector` matches inside the Inspector, as the
 * DOM has it: e2e's text reads give the rendered text, which collapses
 * whitespace and spaces apart the pieces of a qualified name such as
 * `ListPage.addItem`. It reads through the hook the Inspector's mount keeps
 * for tests, the closed root on its host under
 * `Symbol.for("@ayme-dev/inspector/shadow-root")`
 * (`packages/inspector/src/shared/infrastructure/shadowRootHook.ts`), which
 * Playwright's `ayme-inspector=` selector engine reads too.
 */
async function panelTexts(tab: Tab, selector: string): Promise<string[]> {
  await tab.front();
  return tab.browser.evaluate((selector: string) => {
    const key = Symbol.for("@ayme-dev/inspector/shadow-root");
    return [...document.querySelectorAll("[data-ayme-inspector-host]")].flatMap(
      (host) => {
        // The dogfood page mounts the Inspector in an open root.
        const root =
          (host as unknown as Record<symbol, ShadowRoot | undefined>)[key] ??
          host.shadowRoot;
        return [...(root?.querySelectorAll(selector) ?? [])].map(
          (match) => match.textContent ?? ""
        );
      }
    );
  }, selector);
}

/**
 * Drags `handle` by a distance in pixels with the mouse. The Playwright Page
 * Objects dispatch pointer events on the handle; e2e's `swipe` moves the real
 * mouse, which the panel's pointer handlers receive the same way.
 */
async function dragBy(handle: On, deltaX: number, deltaY: number, tab: Tab) {
  const box = await (await handle.front()).boundingBox();
  if (!box) throw new Error("The drag handle is not visible.");
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await tab.screen.swipe({
    from,
    to: { x: from.x + deltaX, y: from.y + deltaY },
  });
}

/** Computed styles host CSS would change if it leaked in, of one element inside the Inspector. */
export type Look = Record<string, string>;

/** The computed `look` of the first element `selector` matches inside the Inspector, read through its mount's test hook. */
export async function panelLook(
  tab: Tab,
  selector: string,
  properties: readonly string[]
): Promise<Look | null> {
  await tab.front();
  return tab.browser.evaluate(
    ({ selector, properties }: { selector: string; properties: string[] }) => {
      const key = Symbol.for("@ayme-dev/inspector/shadow-root");
      for (const host of document.querySelectorAll(
        "[data-ayme-inspector-host]"
      )) {
        const match = (
          host as unknown as Record<symbol, ShadowRoot | undefined>
        )[key]?.querySelector(selector);
        if (!match) continue;
        const style = getComputedStyle(match);
        return Object.fromEntries(
          properties.map((name) => [name, style.getPropertyValue(name)])
        );
      }
      return null;
    },
    { selector, properties: [...properties] }
  );
}

/** The text of the first element `selector` matches, as `panelTexts` reads it. */
async function panelText(tab: Tab, selector: string): Promise<string | null> {
  return (await panelTexts(tab, selector))[0] ?? null;
}

/** The Page lens's Page Structure tree, in the navigator. */
@ayme({ present: (self: Part) => Part.treeShown(self, "Page structure") })
export class PageStructure extends Part {
  private treeOf(root: Locator) {
    return root.getByRole("tree", "Page structure");
  }

  get tree(): On {
    return this.on((root) => this.treeOf(root));
  }

  /** The tree's text, as the DOM has it. */
  async treeText(): Promise<string> {
    // In the navigator: a run card's ref chooser holds a tree of that name too.
    return (
      (await panelText(
        this.tab,
        'nav[aria-label="Navigator"] [role="tree"][aria-label="Page structure"]'
      )) ?? ""
    );
  }

  /** The node tagged with a Page Object member, e.g. "ListPage.addItemButton". */
  nodeOf(member: string): On {
    // The tag carries the full member as its title, on an element with no
    // role; e2e has no `getByTitle`.
    const tag = this.tab.browser.locator(
      `[data-member-tag][title=${JSON.stringify(member)}]`
    );
    return this.on((root) =>
      this.treeOf(root).getByRole("treeitem").filter({ has: tag })
    );
  }

  /** A node by its role and name, e.g. ("checkbox", "Urgent"). */
  nodeNamed(role: string, name: string): On {
    return this.on((root) =>
      this.treeOf(root).getByRole("treeitem", {
        name: new RegExp(
          `^e\\d+ ${escape(role)} ${escape(JSON.stringify(name))}`
        ),
      })
    );
  }

  @ayme.action({
    description:
      'Selects the node tagged with a Page Object member, named in full: the tag ".addItemButton" on a ListPage node is "ListPage.addItemButton".',
  })
  async selectNode(member: string) {
    await this.nodeOf(member).click();
  }

  @ayme.action({
    description:
      'Hovers the node tagged with a Page Object member, named in full as for selectNode ("ListPage.addItemButton"), which highlights it on the page.',
  })
  async hoverNode(member: string) {
    await this.nodeOf(member).hover();
  }

  @ayme.action({
    description:
      'Selects a node by its role and name, e.g. ("checkbox", "Urgent").',
  })
  async selectNodeNamed(role: string, name: string) {
    await this.nodeNamed(role, name).click();
  }
}

/** The Page lens's Page Objects tree: the Page Objects on the page, under the page itself. */
@ayme({ present: (self: Part) => Part.treeShown(self, "Page objects") })
export class PageObjects extends Part {
  @ayme.action({
    description:
      'Selects an object in the tree, by its path: a row of a collection is the Page Object, the collection and the row\'s label, so the "[1]" row of TodoPage\'s items collection is "TodoPage.items[1]".',
  })
  async select(path: string) {
    await this.object(path).click();
  }

  @ayme.action({
    description:
      'Hovers an object in the tree, by its path as for select ("TodoPage.items[1]"), which highlights it on the page.',
  })
  async hover(path: string) {
    await this.object(path).hover();
  }

  /** An object in the tree, by its path, e.g. "ListPage.items[1]". */
  object(path: string): On {
    return this.on((root) =>
      root.getByRole("tree", "Page objects").getByRole("treeitem", path)
    );
  }

  get tree(): On {
    return this.on((root) => root.getByRole("tree", "Page objects"));
  }

  /** The level of an object's row in the tree, by its whole path: "Page /" is 1. */
  async level(path: string): Promise<number> {
    const row = this.on((root) =>
      root
        .getByRole("tree", "Page objects")
        .getByRole("treeitem", { name: new RegExp(`^${escape(path)}$`) })
    );
    return Number(await row.getAttribute("aria-level"));
  }

  /** The paths of the rows the tree shows, in order: "Page /" first. */
  async paths(): Promise<string[]> {
    const rows = this.on((root) =>
      root.getByRole("tree", "Page objects").getByRole("treeitem")
    );
    const paths: string[] = [];
    for (let index = 0; index < (await rows.count()); index += 1)
      paths.push(
        (await rows
          .within((all) => all.nth(index))
          .getAttribute("aria-label")) ?? ""
      );
    return paths;
  }
}

/** The Model lens's list: the Page Object Models the page knows. */
@ayme({ present: (self: Part) => Part.lensShown(self, "Model") })
export class ModelLens extends Part {
  /** The Page Object Model list, "Page object models". */
  get modelList(): On {
    return this.on((root) => root.getByRole("list", "Page object models"));
  }

  /** The class names in the model list, in order. */
  async modelNames(): Promise<string[]> {
    const models = await (
      await this.modelList.within((list) => list.getByRole("button")).front()
    ).all();
    const names = [];
    for (const model of models)
      names.push(await model.getAttribute("aria-label"));
    return names.map((name) => name ?? "");
  }
}

/** How the Tools lens labels its groups. */
export type ToolGroupLabel =
  "Page Object Tools" | "Peek Tools" | "Custom Tools" | "Browser Tools";

const toolGroupLabels: readonly ToolGroupLabel[] = [
  "Page Object Tools",
  "Peek Tools",
  "Custom Tools",
  "Browser Tools",
];

/** The Tools lens's tree: the live tools, grouped. */
@ayme({ present: (self: Part) => Part.lensShown(self, "Tools") })
export class ToolsLens extends Part {
  /** A tool's entry, by name. Pressing it opens the tool's page. */
  tool(name: string): On {
    return this.on((root) => root.getByRole("button", name));
  }

  @ayme.action({
    description: "Selects a tool in the lens, which opens its page.",
  })
  async select(name: string) {
    await this.tool(name).click();
  }

  /** A tool's row in its group's list. */
  row(name: string): On {
    return this.on((root) =>
      root
        .getByRole("listitem")
        .filter({ has: this.tab.screen.getByRole("button", name) })
    );
  }

  /** A tool's entry's description to assistive technology, null when it has none. */
  ariaDescription(name: string): Promise<string | null> {
    return this.tool(name).getAttribute("aria-description");
  }

  /** The listed tools' names, by group, for the groups that list any. */
  async listed(): Promise<Partial<Record<ToolGroupLabel, string[]>>> {
    const listed: Partial<Record<ToolGroupLabel, string[]>> = {};
    for (const label of toolGroupLabels) {
      // By role, as the Playwright Page Object reads them. Each button is
      // named by the tool's whole name, which e2e's text reads space apart.
      const buttons = this.on((root) =>
        root.getByRole("list", label).getByRole("button")
      );
      const names: string[] = [];
      for (let index = 0; index < (await buttons.count()); index += 1)
        names.push(
          (await buttons
            .within((all) => all.nth(index))
            .getAttribute("aria-label")) ?? ""
        );
      if (names.length > 0) listed[label] = names;
    }
    return listed;
  }
}

/** The navigator: search, the lens switcher and the active lens's tree. */
export class Navigator extends Part {
  @ayme.child
  get tools(): ToolsLens {
    return new ToolsLens(this.tab, this.root);
  }

  @ayme.child
  get structure(): PageStructure {
    return new PageStructure(this.tab, this.root);
  }

  @ayme.child
  get objects(): PageObjects {
    return new PageObjects(this.tab, this.root);
  }

  @ayme.child
  get model(): ModelLens {
    return new ModelLens(this.tab, this.root);
  }

  get searchBox(): On {
    return this.on((root) => root.getByRole("searchbox"));
  }

  /**
   * A search result, by its label (`button "Add item"`) or the row's whole
   * text as the screen reads it (`Ref e8 button "Add item" ListPage.addItemButton`).
   * The row's kind, label and description are separate elements, whose text
   * runs together without spaces, so any space in `label` may match none.
   */
  result(label: string): On {
    const words = label
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return this.on((root) =>
      root
        .getByRole("list", "Search results")
        .getByRole("button")
        .filter({ hasText: new RegExp(words.join("\\s*"), "i") })
    );
  }

  @ayme.action({
    description:
      "Selects a search result, by its label, e.g. 'button \"Add item\"', or the row's whole text as the screen shows it.",
  })
  async selectResult(label: string) {
    await this.result(label).click();
  }

  @ayme.action({
    description:
      "Hovers a search result, by its label or the row's whole text as for selectResult, which highlights it on the page.",
  })
  async hoverResult(label: string) {
    await this.result(label).hover();
  }

  /** An item of the active lens's tree, by its text. */
  item(text: string): On {
    return this.on((root) => root.getByRole("button", text));
  }

  @ayme.action({
    description: "Selects an item of the active lens's tree, by its text.",
  })
  async selectItem(text: string) {
    await this.item(text).click();
  }

  lens(name: LensName): On {
    return this.on((root) =>
      root.getByRole("group", "Lens").getByRole("button", name)
    );
  }

  get searchResults(): On {
    return this.on((root) =>
      root.getByRole("list", "Search results").getByRole("button")
    );
  }

  /** What the navigator says when a search finds nothing. */
  get nothingMatches(): On {
    // A paragraph with no name; e2e's role type leaves out `paragraph`,
    // which its engine matches as Playwright does.
    return this.on((root) =>
      root
        .getByRole("paragraph" as never)
        .filter({ hasText: /^Nothing matches\.$/ })
    );
  }

  @ayme.action({ description: "Shows a lens: Page, Model or Tools." })
  async showLens(name: LensName) {
    await this.lens(name).click();
  }

  /** The Page lens's switch between its trees, named after the one shown. */
  get pageTreeSwitch(): On {
    return this.on((root) => root.getByRole("button", { name: /^View: / }));
  }

  /**
   * Whether the Page lens has its switch, for `showPageTree`: not while
   * WebMCP is off, which the Connections pill tells from any lens.
   */
  static async hasPageTreeSwitch(self: Navigator): Promise<string | true> {
    const off = await panelOf(self.tab.screenInFront())
      .getByRole("button", "Connections: WebMCP off")
      .isVisible();
    return off
      ? "WebMCP is off: the Page lens shows its Page Objects only."
      : true;
  }

  @ayme.action({
    description:
      "Shows the Page lens with one of its trees: Page Objects or Page Structure.",
    available: (self: Navigator) => Navigator.hasPageTreeSwitch(self),
  })
  async showPageTree(tree: PageTreeName) {
    if ((await this.lens("Page").getAttribute("aria-pressed")) !== "true")
      await this.showLens("Page");
    const shown = (await this.pageTreeSwitch.getAttribute("aria-label")) ?? "";
    if (!shown.startsWith(`View: ${tree}.`)) await this.pageTreeSwitch.click();
  }

  @ayme.action({
    description:
      "Searches every lens: the Page lens by the tree it shows, so refs only while Page Structure shows.",
  })
  async search(query: string) {
    await this.searchBox.fill(query);
  }
}

/**
 * "What the model sees" in a detail view: a structure node's page state and
 * the Page Object definitions an agent receives. It starts collapsed.
 */
/**
 * What the model sees of the selected detail, as CSS for the mount's hook:
 * a tool page and a structure node each have one, in the Selected region.
 */
const inModelSees =
  'section[aria-label="Selected"] section[aria-label="What the model sees"]';

export class WhatTheModelSees extends Part {
  constructor(tab: Tab, scope: Root) {
    super(tab, (screen) =>
      scope(screen).getByRole("region", "What the model sees")
    );
  }

  get toggle(): On {
    return this.on((root) =>
      root.getByRole("button", { name: /^What the model sees/ })
    );
  }

  /** The Page Object definitions, as snapshot renders them. */
  get definitions(): On {
    return this.on((root) => root.getByLabel("Page object definitions"));
  }

  /** The Page Object definitions' text, line by line as the panel shows it. */
  definitionsText(): Promise<string | null> {
    return panelText(
      this.tab,
      `${inModelSees} pre[aria-label="Page object definitions"]`
    );
  }

  /**
   * A tool's input schema, parsed from what the block shows. It waits for
   * the block, as the Playwright Page Object's `textContent()` does.
   */
  async schemaValue(toolName: string): Promise<unknown> {
    const label = JSON.stringify(`${toolName} input schema`);
    const read = () =>
      panelText(this.tab, `${inModelSees} pre[aria-label=${label}]`);
    await expect.poll(read).not.toBeNull();
    return JSON.parse((await read()) ?? "");
  }

  /** The page state's text, line by line as the panel shows it. */
  pageStateText(): Promise<string | null> {
    return panelText(this.tab, `${inModelSees} [aria-label="Page state"]`);
  }

  /** A structure node's own lines of the page state, without its children. */
  get pageState(): On {
    return this.on((root) => root.getByLabel("Page state"));
  }

  @ayme.action({ description: "Opens what the model sees, when it is closed." })
  async open() {
    if ((await this.toggle.getAttribute("aria-expanded")) !== "true")
      await this.toggle.click();
  }
}

/** A value for one argument, as a person would enter it. */
export type ArgumentValue = string | number | boolean;

/** `fill_form`'s form: one row per field to fill. */
export class FillForm extends Part {
  control(name: string): On {
    return this.on((list) => list.getByRole("listitem").getByLabel(name));
  }

  /** Sets a field: text for a textbox, a checked state for a checkbox. */
  @ayme.action({
    description:
      "Sets a field: text for a textbox, true or false for a checkbox.",
  })
  async set(name: string, value: string | boolean) {
    const control = this.control(name);
    if (typeof value === "string") await control.fill(value);
    else if (value) await control.check();
    else await (await control.front()).uncheck();
  }

  /** Undoes the change to one field. */
  @ayme.action({ description: "Undoes the change to one field." })
  async undo(name: string) {
    await this.on((list) =>
      list.getByRole("button", `Undo the change to ${name}`)
    ).click();
  }
}

/** A run card's key field: Esc switches it from recording a key press to searching key names. */
export class KeyField extends Part {
  constructor(
    tab: Tab,
    card: Root,
    private readonly path: string
  ) {
    super(tab, card);
  }

  get input(): On {
    return this.on((card) => card.getByRole("combobox", this.path));
  }

  get modeButton(): On {
    return this.on((card) =>
      card.getByRole("button", {
        name: /^(Search key names|Record a key press) instead$/,
      })
    );
  }

  /** Switches to searching and types a key name, e.g. "F2". */
  async search(text: string) {
    await this.input.click();
    // Recording now: Esc switches it to searching.
    if (
      (await this.modeButton.getAttribute("aria-label")) ===
      "Search key names instead"
    )
      await this.tab.browser.keyboard.press("Escape");
    await this.input.fill(text);
  }
}

/** `generate_locator`'s groups of targets, each with the locators a run gave them. */
@ayme({
  present: (self: Part) =>
    Part.shows(self, (card) => card.getByRole("list", "Locator groups")),
})
export class LocatorGroups extends Part {
  /** One group, in the card's list of groups. */
  private group(number: number) {
    return (card: Locator) =>
      card
        .getByRole("list", "Locator groups")
        .getByRole("listitem", `Group ${number}`);
  }

  get addGroupButton(): On {
    return this.on((card) => card.getByRole("button", "Add group"));
  }

  @ayme.action({ description: "Adds an empty group." })
  async addGroup() {
    await this.addGroupButton.click();
  }

  /** The locator the last run gave a target. */
  locator(number: number, ref: string): On {
    return this.on((card) =>
      this.group(number)(card).getByLabel(`Locator for ${ref}`)
    );
  }

  /** Adds targets from a group's tree, or removes ones it has, by ref. */
  @ayme.action({
    description:
      "Adds targets to a group, by number from 1, from its tree, or removes ones it has, by ref.",
  })
  async toggleFromTree(number: number, ...refs: string[]) {
    const treeButton = this.on((card) =>
      this.group(number)(card).getByRole("button", "Add from tree")
    );
    if ((await treeButton.getAttribute("aria-expanded")) !== "true")
      await treeButton.click();
    for (const ref of refs)
      await this.on((card) =>
        this.group(number)(card)
          .getByRole("tree", `Add targets to group ${number}`)
          .getByRole("treeitem")
          .filter({ hasText: new RegExp(`^${ref}(?!\\d)`) })
      ).click();
  }
}

/**
 * A run card's ref field: it chooses a ref from a searchable tree of the
 * page's structure, or by pointing at the page. A card has one ref field.
 */
export class RefField extends Part {
  constructor(
    tab: Tab,
    card: Root,
    private readonly path: string
  ) {
    super(tab, card);
  }

  /** Shows the ref chosen, e.g. `e6 button "Add item"`, and opens the tree. */
  get chooser(): On {
    return this.on((card) => card.getByRole("button", this.path));
  }

  /** The crosshair: picks a ref by pointing at the page. */
  get pickButton(): On {
    return this.on((card) =>
      card.getByRole("button", "Pick an element on the page")
    );
  }

  get search(): On {
    return this.on((card) =>
      card.getByRole("textbox", "Search the page structure")
    );
  }

  /** The tree's nodes, each read as its ref, role and name. */
  get nodes(): On {
    return this.on((card) =>
      card.getByRole("tree", "Page structure").getByRole("treeitem")
    );
  }

  /** The ref chosen, as the field shows it, e.g. `e6 button "Add item"`. */
  async value(): Promise<string | undefined> {
    const text = await this.chooser.textContent();
    return text === "Choose an element" ? undefined : (text ?? undefined);
  }

  /** A node of the tree, by its ref, e.g. "e6". */
  node(ref: string): On {
    return this.nodes.within((nodes) =>
      nodes.filter({ hasText: new RegExp(`^${ref}(?!\\d)`) })
    );
  }

  /** A node of the tree, by its role and name, e.g. button "Add item". */
  nodeNamed(role: string, name: string): On {
    // e2e reads rendered text, which may space the ref, role and name apart.
    const text = `^e\\d+ ?${escape(role)} ?${escape(JSON.stringify(name))}$`;
    return this.nodes.within((nodes) =>
      nodes.filter({ hasText: new RegExp(text) })
    );
  }

  /** Opens the tree, when it's closed. */
  async open() {
    if ((await this.chooser.getAttribute("aria-expanded")) !== "true")
      await this.chooser.click();
  }

  async find(query: string) {
    await this.open();
    await this.search.fill(query);
  }

  async choose(ref: string) {
    await this.find(ref);
    await this.node(ref).click();
  }

  /**
   * Starts picking on the page; the next click on the page picks. Picking
   * reads the panel's look at the page, so it waits for the structure first.
   */
  async pickOnPage() {
    if ((await this.pickButton.getAttribute("aria-pressed")) === "true") return;
    await this.open();
    await (await this.nodes.within((nodes) => nodes.first()).front()).waitFor();
    await this.pickButton.click();
  }
}

/**
 * The run card: runs one tool. Run is always there; when the tool needs
 * input, the first press opens the typed form.
 */
export class RunCard extends Part {
  get runButton(): On {
    return this.on((root) => root.getByRole("button", "Run"));
  }

  /** Shows or hides the form, on a card with a head. */
  get argumentsToggle(): On {
    return this.on((root) =>
      root.getByRole("button", { name: /^(Show|Hide) the arguments for / })
    );
  }

  get jsonSwitch(): On {
    return this.on((root) =>
      root.getByRole("group", "Arguments editor").getByRole("button", "JSON")
    );
  }

  get formSwitch(): On {
    return this.on((root) =>
      root.getByRole("group", "Arguments editor").getByRole("button", "Form")
    );
  }

  /** The control of one argument, by its path, e.g. "text". */
  field(path: string): On {
    return this.on((root) => root.getByLabel(path));
  }

  /** Why the session would refuse a call now, under the tool's name. */
  get reason(): On {
    return this.on((root) =>
      // e2e's Role type leaves out `note`, which its engine matches.
      root.getByRole("note" as never, "Why it is unavailable")
    );
  }

  /** A key argument's field, by its path, e.g. "key". */
  keyField(path = "key"): KeyField {
    return new KeyField(this.tab, this.root, path);
  }

  /** `generate_locator`'s groups. */
  @ayme.child
  get locatorGroups(): LocatorGroups {
    return new LocatorGroups(this.tab, this.root);
  }

  /** `fill_form`'s form. */
  @ayme.child
  get fillForm(): FillForm {
    return new FillForm(
      this.tab,
      this.inside((card) => card.getByRole("list", "Form fields"))
    );
  }

  /** A ref argument's field, by its path, e.g. "ref". */
  refField(path = "ref"): RefField {
    return new RefField(this.tab, this.root, path);
  }

  @ayme.action({
    description:
      'Opens the chooser of a ref argument, by its path, e.g. "target".',
  })
  async openChooser(field: string) {
    await this.refField(field).open();
  }

  @ayme.action({
    description:
      "Starts picking a ref argument, by its path, by pointing at the page: the next click on the page picks.",
  })
  async pickOnPage(field: string) {
    await this.refField(field).pickOnPage();
  }

  /** The items a rooted action can run on. */
  get items(): On {
    return this.on((root) =>
      root.getByRole("radiogroup", "Instance").getByRole("radio")
    );
  }

  @ayme.action({
    description: "Switches the arguments editor to JSON or Form.",
  })
  async switchEditor(to: "JSON" | "Form") {
    await (to === "JSON" ? this.jsonSwitch : this.formSwitch).click();
  }

  @ayme.action({
    description: "Chooses an option of one argument's select, by its path.",
  })
  async choose(path: string, option: string) {
    await this.field(path).selectOption(option);
  }

  @ayme.action({ description: "Presses Run, with the arguments as they are." })
  async pressRun() {
    await this.runButton.click();
  }

  /** Opens the form, on a card whose form is closed. */
  @ayme.action({ description: "Opens the arguments form, when it is closed." })
  async openArguments() {
    if (
      (await this.argumentsToggle.count()) &&
      (await this.argumentsToggle.getAttribute("aria-expanded")) === "false"
    )
      await this.argumentsToggle.click();
  }

  /** Fills the typed form with the given arguments, by name. */
  @ayme.action({
    description: "Fills the typed form with the given arguments, by name.",
  })
  async fill(args: Readonly<Record<string, ArgumentValue>>) {
    await this.openArguments();
    for (const [path, value] of Object.entries(args)) {
      const field = this.field(path);
      if ((await field.getAttribute("aria-haspopup")) === "tree") {
        await this.refField(path).choose(String(value));
        continue;
      }
      // A key field is a combobox of its own; a select's role is implicit.
      if ((await field.getAttribute("role")) === "combobox") {
        await this.keyField(path).search(String(value));
        continue;
      }
      if (typeof value === "boolean") {
        if (value) await field.check();
        else await (await field.front()).uncheck();
      } else if (
        await this.on((root) => root.getByRole("combobox", path)).count()
      )
        await (await field.front()).selectOption(String(value));
      else await field.fill(String(value));
    }
  }

  /** Chooses the item a rooted action runs on, by what it shows. */
  @ayme.action({
    description: "Chooses the item a rooted action runs on, by what it shows.",
  })
  async pickItem(label: string) {
    await this.items
      .within((items) => items.filter({ hasText: label }))
      .click();
  }

  @ayme.action({ description: "Fills the arguments and runs the tool." })
  async run(args: Readonly<Record<string, ArgumentValue>> = {}) {
    await this.fill(args);
    await this.runButton.click();
  }
}

/** A structure node's view in the detail pane. */
// By the node's article: the page's detail has a Tools region too, whose
// cards are not in a group per tool, so `runTool` finds none of them.
@ayme({
  present: (self: Part) =>
    Part.shows(self, (view) =>
      view.getByRole("article", "Structure node").getByRole("region", "Tools")
    ),
})
export class NodeView extends Part {
  /** The node's own view, an article named "Structure node". */
  get article(): On {
    return this.on((root) => root.getByRole("article", "Structure node"));
  }

  @ayme.child
  get modelSees(): WhatTheModelSees {
    return new WhatTheModelSees(this.tab, this.root);
  }

  /** The run slot of one single-element tool the node offers, by the tool's name. */
  tool(name: string): On {
    return this.on((root) =>
      root.getByRole("region", "Tools").getByRole("group", name)
    );
  }

  /** The run card of one single-element tool the node offers. */
  runCard(name: string): RunCard {
    return new RunCard(
      this.tab,
      this.inside((root) =>
        root
          .getByRole("region", "Tools")
          .getByRole("group", name)
          .getByRole("form")
      )
    );
  }

  @ayme.action({
    description:
      "Runs one of the tools under Tools in the selected node's view, by name, with the given arguments, filled in by name.",
  })
  async runTool(name: string, args: Readonly<Record<string, ArgumentValue>>) {
    await this.runCard(name).run(args);
  }
}

/** A tool's page in the detail pane: an article named after the tool. */
export class ToolPage extends Part {
  constructor(tab: Tab, detail: Root) {
    // A Structure node's view is an article too. The page's own marker,
    // `data-tool-page`, is CSS only e2e's `e2e-roots=` reaches, from which no
    // role query goes on into the closed root, so the node's article is
    // left out by its name.
    super(tab, (screen) =>
      detail(screen).getByRole("article", { name: /^(?!Structure node$)/ })
    );
  }

  @ayme.child
  get modelSees(): WhatTheModelSees {
    return new WhatTheModelSees(this.tab, this.root);
  }

  @ayme.child
  get card(): RunCard {
    return new RunCard(
      this.tab,
      this.inside((root) => root.getByRole("form"))
    );
  }

  get title(): On {
    return this.on((root) => root.getByRole("heading", { level: 2 }));
  }

  /** The mark beside its name of a tool marked destructive. */
  get destructiveMark(): On {
    // Beside the name only: the run card has a mark of its own.
    return this.tab.css(
      "article[data-tool-page] > div:first-child > [data-destructive-mark]"
    );
  }

  /** Its description's text, or "" for a tool without one. */
  async descriptionText(): Promise<string> {
    // The paragraph directly in the page: the cards hold paragraphs too.
    const description = this.tab.css("article[data-tool-page] > p");
    return (await description.count())
      ? ((await description.textContent()) ?? "")
      : "";
  }
}

/** The detail of the page, a Page Object or a Page Object Model. */
// Present with its children or with its root element's fold: a Page Object
// without children, selected by its root's ref, has the fold only.
@ayme({
  present: async (self: Part) =>
    (await ModelDetailView.showsChildren(self)) ||
    Part.shows(self, (view) => view.getByRole("region", "Element")),
})
export class ModelDetailView extends Part {
  /** Whether the detail lists children, for the member actions. */
  static showsChildren(self: Part): Promise<boolean> {
    return Part.shows(self, (view) => view.getByRole("region", "Children"));
  }

  get title(): On {
    return this.on((root) => root.getByRole("heading", { level: 3 }));
  }

  /**
   * The line under the title, as the DOM has it: what a Page Object is,
   * and the ref of its root element when that is what was selected. It has
   * no role or name.
   */
  subtitle(): Promise<string | null> {
    return panelText(this.tab, 'section[aria-label="Selected"] h3 + span');
  }

  /** The element folded under a Page Object selected by its root's ref. */
  get element(): On {
    return this.on((root) => root.getByRole("region", "Element"));
  }

  get elementToggle(): On {
    return this.on((root) =>
      root
        .getByRole("region", "Element")
        .getByRole("button", { name: /^Element · / })
    );
  }

  @ayme.action({
    description:
      "Opens the element folded under a Page Object selected by its root element's ref.",
    available: (self: ModelDetailView) =>
      Part.shows(self, (view) => view.getByRole("region", "Element")),
  })
  async showElement() {
    if ((await this.elementToggle.getAttribute("aria-expanded")) !== "true")
      await this.elementToggle.click();
  }

  /** One fact of a member's detail: "Owner", "Declared as", "On the page". */
  fact(term: string): On {
    return this.on((root) =>
      root
        .getByRole("group", term)
        // The `<dd>`. e2e's role type leaves out `definition`, which its
        // engine matches as Playwright does.
        .getByRole("definition" as never)
    );
  }

  /** A child, by name: it highlights while hovered, and selects on click. */
  member(name: string): On {
    return this.on((root) =>
      root.getByRole("region", "Children").getByLabel(name)
    );
  }

  @ayme.action({
    description: "Selects one of the members, by its name.",
    available: (self: ModelDetailView) => ModelDetailView.showsChildren(self),
  })
  async selectMember(name: string) {
    await this.member(name).click();
  }

  @ayme.action({
    description:
      "Hovers one of the members, by its name, which highlights it on the page.",
    available: (self: ModelDetailView) => ModelDetailView.showsChildren(self),
  })
  async hoverMember(name: string) {
    await this.member(name).hover();
  }
}

/** The detail pane: the view of what's selected, with its run cards. */
export class DetailPane extends Part {
  /**
   * The opacity of the view's only run card, as `runCard()` without a name
   * finds it. e2e has no CSS matcher, so it is read in the panel.
   */
  async cardOpacity() {
    return (
      await panelLook(this.tab, 'section[aria-label="Selected"] form', [
        "opacity",
      ])
    )?.opacity;
  }

  @ayme.child
  get model(): ModelDetailView {
    return new ModelDetailView(this.tab, this.root);
  }

  @ayme.child
  get node(): NodeView {
    return new NodeView(this.tab, this.root);
  }

  @ayme.child
  get toolPage(): ToolPage {
    return new ToolPage(this.tab, this.root);
  }

  /** A run card, by its action's name; without one, the view's only card. */
  runCard(action?: string): RunCard {
    return new RunCard(
      this.tab,
      this.inside((root) =>
        action === undefined
          ? root.getByRole("form")
          : root.getByRole("form", action)
      )
    );
  }
}

/** One Interaction of a run: a call it made on the page. */
export type RunInteraction = {
  operation: string;
  /** The member it acted on, or else its locator. */
  target: string;
  value?: string;
};

/** What a run's card shows, read at once and as the DOM has it. */
export type RunSnapshot = {
  status: string | null;
  caller: { icon: string } | { text: string } | null;
  /** The toggle's text: what the run ran, on what. */
  toggle: string;
  /** Whether the toggle marks its target gone from the page. */
  targetGone: boolean;
  /** Its arguments, as JSON; null when it had none. */
  arguments: string | null;
  interactions: RunInteraction[];
  error: string | null;
  /** Its result, while shown. */
  result: string | null;
  /** Whether it ran before the page last loaded. */
  earlierPage: boolean;
  /** The tools of the runs it started, in order. */
  childTools: string[];
};

/** Which match of a run's CSS path is the run. */
type Pick = "first" | "last";

/**
 * Reads one run's card through the Inspector mount's test hook (see
 * `panelTexts`): the Playwright Page Objects read these parts with
 * `evaluate` and DOM text, which e2e's locators do not give.
 */
/**
 * One step from the timeline to a run: the CSS that matches it and which
 * match to take. A step after the first matches only the runs its previous
 * step's run started.
 */
type RunStep = { selector: string; pick: Pick };

async function readRun(
  tab: Tab,
  steps: readonly RunStep[]
): Promise<RunSnapshot | null> {
  await tab.front();
  // As a JSON string: e2e's evaluate types its result as JSON, and a
  // snapshot's optional parts don't fit that type.
  const json = await tab.browser.evaluate(
    (steps: RunStep[]) => {
      const key = Symbol.for("@ayme-dev/inspector/shadow-root");
      const [first, ...rest] = steps;
      const roots = [
        ...document.querySelectorAll("[data-ayme-inspector-host]"),
      ].flatMap((host) => {
        const root = (
          host as unknown as Record<symbol, ShadowRoot | undefined>
        )[key];
        return root ? [root] : [];
      });
      const take = (matches: Element[], pick: Pick) =>
        pick === "first" ? matches[0] : matches.at(-1);
      let run = take(
        roots.flatMap((root) => [...root.querySelectorAll(first!.selector)]),
        first!.pick
      );
      for (const step of rest) {
        const parent = run;
        // The runs this one started, not those its children started.
        run = take(
          [...(parent?.querySelectorAll(step.selector) ?? [])].filter(
            (child) => child.parentElement?.closest("li") === parent
          ),
          step.pick
        );
      }
      // An ancestor comes first in document order: the run's own card.
      const card = run?.querySelector("[data-run-card]");
      if (!run || !card) return "null";
      const text = (element: Element | null | undefined) =>
        element ? (element.textContent ?? "") : null;
      const toggle = card.querySelector("button[aria-expanded]");
      const callerMark = card.querySelector('[title^="Run by "]');
      const childRuns = run.querySelector('[aria-label="Child runs"]');
      return JSON.stringify({
        status:
          run
            .querySelector(
              '[role="img"][aria-label="Running"], [role="img"][aria-label="Succeeded"], [role="img"][aria-label="Failed"]'
            )
            ?.getAttribute("aria-label") ?? null,
        caller: callerMark
          ? callerMark.getAttribute("role") === "img"
            ? { icon: callerMark.getAttribute("aria-label") ?? "" }
            : { text: callerMark.textContent ?? "" }
          : null,
        toggle: text(toggle) ?? "",
        targetGone:
          toggle
            ?.querySelector('[title^="Not available to highlight:"]')
            ?.getAttribute("data-gone") === "true",
        arguments: text(card.querySelector('figure[aria-label="Arguments"]')),
        interactions: [
          ...card.querySelectorAll('ol[aria-label="Interactions"] > li'),
        ].map((item) => {
          const [operation = "", value] = [
            ...item.querySelectorAll(":scope > span"),
          ].map((span) => span.textContent ?? "");
          return {
            operation,
            target: item.querySelector("button")?.textContent ?? "",
            ...(value === undefined ? {} : { value }),
          };
        }),
        error: text(card.querySelector('[role="note"][aria-label="Error"]')),
        result: text(card.querySelector('figure[aria-label="Result"]')),
        earlierPage: [...card.querySelectorAll("*")].some(
          (element) => element.textContent === "Earlier page"
        ),
        childTools: [...(childRuns?.querySelectorAll(":scope > li") ?? [])].map(
          (item) => item.getAttribute("aria-label") ?? ""
        ),
      });
    },
    [...steps]
  );
  return JSON.parse(json) as RunSnapshot | null;
}

/**
 * One run in the Runs timeline, top-level or nested under the run that
 * started it, by its CSS path in the panel: the parts that tell runs apart
 * (a list's own items, a run's own card) have no role or name.
 */
export class RunEntry {
  constructor(
    private readonly tab: Tab,
    private readonly steps: readonly RunStep[],
    /**
     * CSS for the run's element, for pressing or hovering something in it:
     * the same run `steps` reads, as one selector.
     */
    private readonly css: string
  ) {}

  /**
   * Its own card, which holds its controls: a child run's card sits in the
   * Child runs list after it (`li > div > [data-run-card]`), as `readRun`
   * reads it.
   */
  private get card(): On {
    return this.tab.css(`${this.css} > * > [data-run-card]`);
  }

  /** What its card shows now, or null while it is not in the timeline. */
  read(): Promise<RunSnapshot | null> {
    return readRun(this.tab, this.steps);
  }

  /** Running, Succeeded or Failed. */
  async status() {
    return (await this.read())?.status ?? null;
  }

  /** Who started it: a built-in Caller's icon label, or another Caller's name. */
  async caller() {
    return (await this.read())?.caller ?? null;
  }

  /** Its own Interactions, in order. */
  async interactionList(): Promise<RunInteraction[]> {
    return (await this.read())?.interactions ?? [];
  }

  /** Its child runs' tools, in the order it started them. */
  async childTools(): Promise<string[]> {
    return (await this.read())?.childTools ?? [];
  }

  /** What an Interaction acted on; hovering it highlights that element. */
  interactionTarget(index: number): On {
    return this.card.within((card) =>
      card
        .getByRole("list", "Interactions")
        .first()
        .getByRole("listitem")
        .nth(index)
        .getByRole("button")
    );
  }

  /** Copies its result. */
  get copyResultButton(): On {
    return this.card.within((card) => card.getByRole("button", "Copy").first());
  }

  /** What its card announces, such as "Copied" once a copy landed. */
  get announced(): On {
    return this.card.within((card) => card.getByRole("status").first());
  }

  /** Shows or hides its result, on a successful run that returned one. */
  get resultToggle(): On {
    return this.card.within((card) =>
      card.getByRole("button", "Result").first()
    );
  }

  /** Its result as Runs shows it, or null while its Result is closed. */
  async resultText() {
    return (await this.read())?.result ?? null;
  }

  /** The newest child run of one tool, among the runs this one started. */
  child(toolName: string): RunEntry {
    return new RunEntry(
      this.tab,
      [
        ...this.steps,
        {
          selector: `[aria-label="Child runs"] > li[aria-label=${JSON.stringify(toolName)}]`,
          pick: "last",
        },
      ],
      // Its own Child runs list sits in the run's content (`li > div > ol`),
      // so a grandchild of the same name is not matched, as `readRun` skips it.
      `${this.css} > * > ol[aria-label="Child runs"] > li:nth-last-child(1 of [aria-label=${JSON.stringify(toolName)}])`
    );
  }
}

/** Runs: the timeline of the page's Runs, by any Caller, newest first. */
export class RunsView extends Part {
  /** The runs shown, newest first. */
  get runs(): On {
    return this.tab.css('[aria-label="Runs timeline"] > li');
  }

  /** The newest top-level run of one tool. */
  latest(toolName: string): RunEntry {
    const label = `[aria-label=${JSON.stringify(toolName)}]`;
    return new RunEntry(
      this.tab,
      [
        {
          selector: `[aria-label="Runs timeline"] > li${label}`,
          pick: "first",
        },
      ],
      `[aria-label="Runs timeline"] > li:nth-child(1 of ${label})`
    );
  }

  get clearButton(): On {
    return this.on((root) => root.getByRole("button", "Clear"));
  }

  @ayme.action({
    description: "Shows or hides the result of a tool's newest run.",
  })
  async toggleResult(toolName: string) {
    await this.latest(toolName).resultToggle.click();
  }

  @ayme.action({
    description:
      "Hovers one Interaction of a tool's newest run, by its index from 0, which highlights its target.",
  })
  async hoverInteraction(toolName: string, index: number) {
    await this.latest(toolName).interactionTarget(index).hover();
  }

  @ayme.action({ description: "Copies the result of a tool's newest run." })
  async copyResult(toolName: string) {
    await this.latest(toolName).copyResultButton.click();
  }

  @ayme.action({ description: "Clears the Runs timeline." })
  async clear() {
    await this.clearButton.click();
  }

  /** Shows the selection's runs, e.g. "This object". */
  @ayme.action({ description: "Shows only the selection's runs." })
  async showSelection() {
    await this.on((root) =>
      root.getByRole("group", "Runs scope").getByRole("button").first()
    ).click();
  }

  @ayme.action({ description: "Shows every run." })
  async showAll() {
    await this.on((root) =>
      root.getByRole("group", "Runs scope").getByRole("button", "All")
    ).click();
  }
}

export type PanelEdge = "left" | "right" | "top" | "bottom";
export type PanelCorner =
  "top-left" | "top-right" | "bottom-left" | "bottom-right";

/** The panel's frame: its box and its resize handles. */
export class PanelShell extends Part {
  resizeHandle(handle: PanelEdge | PanelCorner): On {
    const kind = handle.includes("-") ? "corner" : "edge";
    return this.on((root) =>
      root.getByRole("separator", `Resize from the ${handle} ${kind}`)
    );
  }

  /** Resizes the panel from one edge or corner by a distance in pixels. */
  @ayme.action({
    description:
      "Resizes the panel from one edge or corner by a distance in pixels.",
  })
  async resizeBy(
    handle: PanelEdge | PanelCorner,
    deltaX: number,
    deltaY: number
  ) {
    await dragBy(this.resizeHandle(handle), deltaX, deltaY, this.tab);
  }

  async box() {
    const box = await (await this.on((root) => root).front()).boundingBox();
    if (!box) throw new Error("The panel is not visible.");
    return box;
  }
}

export type ThemeChoice = "System" | "Light" | "Dark";
export type LayoutChoice =
  "Floating" | "Dock left" | "Dock right" | "Dock to bottom";

/** The theme switch: System, Light, Dark, in turn. */
export class ThemeSwitch extends Part {
  get button(): On {
    return this.on((root) => root.getByRole("button", { name: /^Theme: / }));
  }

  async current(): Promise<ThemeChoice> {
    const name = (await this.button.getAttribute("aria-label")) ?? "";
    const current = /^Theme: (\w+)\./.exec(name)?.[1];
    if (current !== "System" && current !== "Light" && current !== "Dark")
      throw new Error(`The theme switch reads "${name}".`);
    return current;
  }

  @ayme.action({
    description: "Presses the switch, which moves to the next theme.",
  })
  async press() {
    await this.button.click();
  }
}

/** The layout menu: floating, or docked to a side. It opens in the Inspector's portal. */
export class LayoutMenu extends Part {
  get trigger(): On {
    return this.on((root) => root.getByRole("button", { name: /^Layout: / }));
  }

  get menu(): On {
    // Named after its trigger, e.g. "Layout: Floating". Playwright's
    // `{ name: "Layout" }` matches that as a substring, case aside; e2e
    // matches whole names, so the regex says the same.
    return this.tab.on((screen) =>
      screen.getByRole("menu", { name: /layout/i })
    );
  }

  async current(): Promise<LayoutChoice> {
    const name = (await this.trigger.getAttribute("aria-label")) ?? "";
    return name.replace(/^Layout: /, "") as LayoutChoice;
  }

  option(choice: LayoutChoice): On {
    return this.menu.within((menu) => menu.getByRole("menuitemradio", choice));
  }

  @ayme.action({ description: "Opens the layout menu." })
  async open() {
    await this.trigger.click();
  }

  /** Whether the menu is open, for `pick`'s availability rule. */
  static async isOpen(menu: LayoutMenu): Promise<true | string> {
    const open = await menu.tab
      .screenInFront()
      .getByRole("menu", { name: /layout/i })
      .isVisible();
    return open || "the layout menu is closed";
  }

  @ayme.action({
    description: "Picks a layout in the open layout menu.",
    available: (self: LayoutMenu) => LayoutMenu.isOpen(self),
  })
  async pick(choice: LayoutChoice) {
    await this.option(choice).click();
  }

  @ayme.action({ description: "Moves the panel to a layout." })
  async choose(choice: LayoutChoice) {
    await this.trigger.click();
    await this.option(choice).click();
  }
}

/** One row of the Connections popover: how one kind of agent reaches the page. */
export class ConnectionRow {
  constructor(
    private readonly tab: Tab,
    private readonly name: string
  ) {}

  /** The row, a region in the popover. */
  get root(): On {
    return this.tab.on((screen) =>
      screen.getByRole("dialog", "Connections").getByRole("region", this.name)
    );
  }

  /** Its state, e.g. "Published": the last text of its head, with no role of its own. */
  get state(): On {
    return this.tab.css(
      `section[aria-label=${JSON.stringify(this.name)}] > div > span:last-child`
    );
  }
}

/** The Connections pill in the header, and the popover it opens. */
export class Connections extends Part {
  get webMCP(): ConnectionRow {
    return new ConnectionRow(this.tab, "WebMCP");
  }

  get pill(): On {
    return this.on((root) =>
      root.getByRole("button", { name: /^Connections: / })
    );
  }

  @ayme.action({
    description:
      "Opens the Connections popover, which says how agents reach the page.",
  })
  async open() {
    if ((await this.pill.getAttribute("aria-expanded")) !== "true")
      await this.pill.click();
  }
}

/** The panel's header: the title, Connections, the theme, layout and collapse. */
export class InspectorHeader extends Part {
  @ayme.child
  get connections(): Connections {
    return new Connections(this.tab, this.root);
  }

  @ayme.child
  get themeSwitch(): ThemeSwitch {
    return new ThemeSwitch(this.tab, this.root);
  }

  @ayme.child
  get layoutMenu(): LayoutMenu {
    return new LayoutMenu(this.tab, this.root);
  }

  get title(): On {
    return this.on((root) => root.getByRole("heading", "ayme"));
  }

  get collapseButton(): On {
    return this.on((root) => root.getByRole("button", "Collapse inspector"));
  }

  async collapse() {
    await this.collapseButton.click();
  }

  /** Drags the panel by its header. */
  @ayme.action({ description: "Drags the panel by its header, in pixels." })
  async dragBy(deltaX: number, deltaY: number) {
    await dragBy(this.title, deltaX, deltaY, this.tab);
  }
}

/** The collapsed Inspector: the ayme logo, which opens the panel. */
@ayme({ root: (self: CollapsedLogo) => CollapsedLogo.rootOf(self) })
export class CollapsedLogo {
  constructor(private readonly tab: Tab) {}

  /** The logo on its tab's screen, read as `Part.rootOf` reads a part's root. */
  static rootOf(logo: CollapsedLogo) {
    return logo.tab.screenInFront().getByRole("button", "Open ayme") as never;
  }

  get root(): On {
    return this.tab.on((screen) => screen.getByRole("button", "Open ayme"));
  }

  @ayme.action({ description: "Opens the panel from its logo." })
  async open() {
    await this.root.click();
  }
}

@ayme
export class Inspector {
  constructor(readonly tab: Tab) {}

  @ayme.child
  get shell(): PanelShell {
    return new PanelShell(this.tab, panelOf);
  }

  @ayme.child
  get logo(): CollapsedLogo {
    return new CollapsedLogo(this.tab);
  }

  @ayme.child
  get header(): InspectorHeader {
    return new InspectorHeader(this.tab, panelOf);
  }

  @ayme.child
  get navigator(): Navigator {
    return new Navigator(this.tab, (screen) =>
      panelOf(screen).getByRole("navigation", "Navigator")
    );
  }

  /** The Page lens's Page Structure tree, in the navigator. */
  get structure(): PageStructure {
    return this.navigator.structure;
  }

  @ayme.child
  get detail(): DetailPane {
    return new DetailPane(this.tab, (screen) =>
      panelOf(screen).getByRole("region", "Selected")
    );
  }

  @ayme.child
  get runs(): RunsView {
    return new RunsView(this.tab, (screen) =>
      panelOf(screen).getByRole("region", "Runs")
    );
  }

  /** The expanded panel. */
  get panel(): On {
    return this.tab.on(panelOf);
  }

  /**
   * The Inspector's themed container inside its shadow root, which holds
   * the panel and its portal. It has no role or name.
   */
  get container(): On {
    return this.tab.css("[data-ayme-inspector-root]");
  }

  @ayme.action({ description: "Collapses the panel to its logo." })
  async collapse() {
    await this.header.collapse();
  }

  /** Expands the panel if it is collapsed to the logo. */
  @ayme.action({
    description: "Expands the panel if it is collapsed to the logo.",
  })
  async open() {
    await this.tab.front();
    const { screen } = this.tab;
    const logo = screen.getByRole("button", "Open ayme");
    await panelOf(screen).or(logo).waitFor();
    if (await logo.isVisible()) await logo.click();
    await panelOf(screen).waitFor();
  }

  /**
   * Selects a tool in the Tools lens and returns its run card. A search in
   * progress is cleared first: its results replace the lens's tree.
   */
  @ayme.action({
    description: "Selects a tool in the Tools lens and opens its page.",
  })
  async tool(name: string): Promise<RunCard> {
    await this.navigator.showLens("Tools");
    await this.navigator.search("");
    await this.navigator.item(name).click();
    return this.detail.runCard();
  }
}
