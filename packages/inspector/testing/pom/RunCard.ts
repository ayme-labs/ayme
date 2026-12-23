import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { PanelPart } from "./PanelPart";
import { ValueRows } from "./ValueRows";

/** A value for one argument, as a person would enter it. */
export type ArgumentValue =
  | string
  | number
  | boolean
  | readonly (string | number)[]
  | { readonly [name: string]: ArgumentValue };

/**
 * The run card: runs one tool. Run is always there; when the tool needs
 * input, the first press opens the typed form.
 */
export class RunCard extends PanelPart {
  /**
   * @param root the card's form.
   * @param portalRoot an element holding the Inspector's portal, where a
   *   dropdown's list opens.
   */
  constructor(
    root: Locator,
    private readonly portalRoot: Locator
  ) {
    super(root);
  }

  @ayme.child
  get runButton(): Locator {
    return this.root.getByRole("button", { name: "Run", exact: true });
  }

  /** Run's spinner, while a press waits for its turn or runs. */
  @ayme.child
  get runSpinner(): Locator {
    return this.runButton.locator("[data-spinner]");
  }

  /** The mark of a tool marked destructive, before Run, on a card with a head. */
  @ayme.child
  get destructiveMark(): Locator {
    return this.root.locator("[data-destructive-mark]");
  }

  /** Why the tool is unavailable, or that no reason was given, under its name; absent while it's available. */
  @ayme.child
  get reason(): Locator {
    return this.root.getByRole("note", { name: "Why it is unavailable" });
  }

  /** Shows or hides the form, on a card with a head. */
  @ayme.child
  get argumentsToggle(): Locator {
    return this.root.getByRole("button", {
      name: /^(Show|Hide) the arguments for /,
    });
  }

  private get argumentsEditor(): Locator {
    return this.root.getByRole("radiogroup", { name: "Arguments editor" });
  }

  @ayme.child
  get formSwitch(): Locator {
    return this.argumentsEditor.getByRole("radio", { name: "Form" });
  }

  @ayme.child
  get jsonSwitch(): Locator {
    return this.argumentsEditor.getByRole("radio", { name: "JSON" });
  }

  @ayme.child
  get jsonEditor(): Locator {
    return this.root.getByRole("textbox", { name: "Arguments JSON" });
  }

  /** Why the JSON editor's text isn't JSON, or isn't an object. */
  @ayme.child
  get jsonError(): Locator {
    return this.root.getByRole("alert").and(this.root.locator("span"));
  }

  /**
   * How the JSON editor's arguments break the tool's schema, one entry per
   * violation, e.g. "values.zip: must be a string or a number".
   */
  @ayme.collection
  get schemaErrors(): Locator {
    return this.root
      .getByRole("alert", { name: "Schema errors" })
      .getByRole("listitem");
  }

  /** Pretty-prints the JSON editor's text. */
  @ayme.child
  get formatButton(): Locator {
    return this.root.getByRole("button", { name: "Format", exact: true });
  }

  /** The items a rooted action can run on. */
  @ayme.collection
  get items(): Locator {
    return this.root
      .getByRole("radiogroup", { name: "Instance" })
      .getByRole("radio");
  }

  /** The item it runs on, of those the person picks from; absent while none is picked. */
  @ayme.child
  get pickedItem(): Locator {
    return this.root
      .getByRole("radiogroup", { name: "Instance" })
      .getByRole("radio", { checked: true });
  }

  /** That the item the person picked is gone from the page; absent until it is. */
  @ayme.child
  get goneItem(): Locator {
    return this.root
      .getByRole("status", { name: "Picked instance" })
      .locator("p");
  }

  /** What a screen reader hears while a press waits for its turn or runs. */
  @ayme.child
  get progress(): Locator {
    return this.outcome.locator("[data-progress]");
  }

  /** The last ended run's status, its duration, and its error. */
  @ayme.child
  get lastResult(): Locator {
    return this.outcome.locator("[data-status]");
  }

  private get outcome(): Locator {
    return this.root.getByRole("status", { name: "Last result" });
  }

  /** What ayme says under the last run's error of why it failed. */
  @ayme.child
  get lastResultNote(): Locator {
    return this.lastResult.getByRole("note", { name: "Note" });
  }

  /** Shows the last successful run in Runs. */
  @ayme.child
  get lastSuccessLink(): Locator {
    return this.lastResult.getByRole("button", {
      name: /^(Show in runs|Last success)/,
    });
  }

  /**
   * The control of one argument, by its path, e.g. "text" or "details.due".
   * A list's entries are "tags 1", "tags 2" and so on.
   */
  field(path: string): Locator {
    return this.root.getByLabel(path, { exact: true });
  }

  /** The options a dropdown's open list shows, by its field's path. */
  options(path: string): Locator {
    return this.portalRoot
      .getByRole("listbox", { name: path, exact: true })
      .getByRole("option");
  }

  /** Chooses an option of a dropdown, by what it shows. */
  async choose(path: string, label: string) {
    await this.field(path).click();
    await this.options(path).first().waitFor();
    const options = await this.options(path).allTextContents();
    const at = options.findIndex(
      // The default's option says so while another is chosen.
      (option) => option === label || option === `${label} (default)`
    );
    if (at === -1)
      throw new Error(`${path} offers ${options.join(", ")}, not ${label}.`);
    await this.options(path).nth(at).click();
  }

  /**
   * The group a field sits in, by the field's path: an object's, or the
   * unlabelled one of a destructured parameter's fields.
   */
  fieldGroup(path: string): Locator {
    return this.root.getByRole("group").filter({
      has: this.root.page().getByLabel(path, { exact: true }),
    });
  }

  /** A map of labelled values, by its path, e.g. "values". */
  valueRows(path: string): ValueRows {
    return new ValueRows(this.root, path);
  }

  /** Opens the form, on a card whose form is closed. */
  @ayme.action({
    description: "Opens the form, on a card whose form is closed.",
  })
  async openArguments() {
    if (
      (await this.argumentsToggle.count()) &&
      (await this.argumentsToggle.getAttribute("aria-expanded")) === "false"
    )
      await this.argumentsToggle.click();
  }

  /** Chooses the item a rooted action runs on, by what it shows. */
  @ayme.action({
    description: "Chooses the item a rooted action runs on, by what it shows.",
  })
  async pickItem(label: string) {
    await this.items.filter({ hasText: label }).click();
  }

  /** Fills the typed form with the given arguments. */
  @ayme.action({
    description: "Fills the typed form with the given arguments, by name.",
  })
  async fill(args: Readonly<Record<string, ArgumentValue>>) {
    await this.openArguments();
    for (const [name, value] of Object.entries(args))
      await this.fillField(name, value);
  }

  /** Types the arguments into the JSON editor. */
  @ayme.action({
    description: "Types the arguments into the JSON editor, as JSON text.",
  })
  async fillJson(text: string) {
    await this.openArguments();
    await this.jsonSwitch.click();
    await this.jsonEditor.fill(text);
  }

  /** Fills the arguments, picks the item when given, and runs the tool. */
  async run(
    args: Readonly<Record<string, ArgumentValue>> = {},
    { item }: { item?: string } = {}
  ) {
    await this.fill(args);
    if (item !== undefined) await this.pickItem(item);
    await this.runButton.click();
  }

  private async fillField(path: string, value: ArgumentValue) {
    if (Array.isArray(value)) {
      for (const [index, entry] of value.entries()) {
        await this.root
          .getByRole("button", { name: `Add to ${path}`, exact: true })
          .click();
        await this.fillField(`${path} ${index + 1}`, entry);
      }
      return;
    }
    const rows = this.valueRows(path);
    if (typeof value === "object" && (await rows.root.count()))
      return await rows.fill(
        value as Readonly<Record<string, string | number>>
      );
    const field = this.field(path);
    const kind = (await field.count())
      ? await field.evaluate((element) =>
          element instanceof HTMLInputElement
            ? element.type
            : element.tagName.toLowerCase()
        )
      : "none";
    if (typeof value === "object" && kind !== "textarea") {
      // An object: an optional one is switched on, then each entry filled.
      if (kind === "checkbox") await field.setChecked(true);
      for (const [name, entry] of Object.entries(value))
        await this.fillField(`${path}.${name}`, entry);
    } else if (typeof value === "boolean") await field.setChecked(value);
    else if (kind === "button") await this.choose(path, String(value));
    else if (kind === "number" || kind === "email") {
      // playwright-lite's fill assigned these inputs' value directly, which
      // React's controlled input never sees; typing reaches it. Its timeout
      // covers the whole text, one render per key, so it gets expect's 5 s.
      // playwright-lite 0.7.0 fixes this: drop this branch once the component
      // tests pass without it.
      await field.fill("");
      await field.pressSequentially(String(value), { timeout: 5_000 });
    } else
      await field.fill(
        typeof value === "object" ? JSON.stringify(value) : String(value)
      );
  }
}
