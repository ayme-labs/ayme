import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page as browserPage, userEvent } from "vitest/browser";
import { createPage } from "@ayme-dev/playwright-lite";

import { listRunnableTools, type RunnableTool } from "../domain/runnableTools";
import {
  aChildRun,
  anInteraction,
  anItem,
  aRun,
} from "../../../testing/runs/runs";
import { renderPart } from "../../../testing/renderPart";
import { RunCard as RunCardPart } from "../../../testing";
import { argumentViolationsOf } from "../infrastructure/argumentViolations";
import { schemaText } from "../infrastructure/schemaText";
import { RunCard, type RunCardProps } from "./RunCard";

// Component tests: the run card with fixture tools and runs, driven through
// its page object on playwright-lite. Each checks what the card shows and
// what it asks to run.

const page = createPage();
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

const clearList: RunnableTool = {
  name: "ListPage.clearList",
  action: "clearList",
  description: "Remove every item.",
  present: true,
  available: true,
  argumentsSchema: { type: "object", properties: {} },
};

const addItem: RunnableTool = {
  name: "ListPage.addItem",
  action: "addItem",
  description: "Add an item to the list.",
  present: true,
  available: true,
  argumentsSchema: {
    type: "object",
    properties: {
      text: { type: "string" },
      copies: { type: "integer" },
      urgent: { type: "boolean" },
      priority: { type: "string", enum: ["low", "normal", "high"] },
      details: {
        type: "object",
        properties: {
          contact: { type: "string", format: "email" },
          tags: { type: "array", items: { type: "string" } },
        },
      },
    },
    required: ["text"],
  } as RunnableTool["argumentsSchema"],
};

const rename: RunnableTool = {
  name: "ListItem.rename",
  action: "rename",
  description: "Rename this item.",
  present: true,
  available: true,
  argumentsSchema: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
  },
  rooted: true,
};

const milk = anItem("ListPage.items[0]", {
  id: "po3",
  ref: "e3",
  label: "Milk",
});
const eggs = anItem("ListPage.items[1]", {
  id: "po6",
  ref: "e6",
  label: "Eggs",
});

function renderCard(props: Partial<RunCardProps> & Pick<RunCardProps, "tool">) {
  const onRun = vi.fn();
  const onShowRun = vi.fn();
  let change!: (changed: Partial<RunCardProps>) => void;
  function ChangingCard() {
    const [shown, setShown] = useState(props);
    useEffect(() => {
      change = (changed) => setShown((current) => ({ ...current, ...changed }));
    }, []);
    return (
      <RunCard
        schemaText={schemaText}
        runs={[]}
        onRun={onRun}
        onShowRun={onShowRun}
        argumentViolations={argumentViolationsOf(props.tool)}
        {...shown}
      />
    );
  }
  unmounts.push(renderPart(<ChangingCard />));
  const card = new RunCardPart(
    page.getByRole("form", { name: props.tool.action, exact: true }),
    page.locator("[data-ayme-inspector-portal]")
  );
  return {
    card,
    onRun,
    onShowRun,
    /** Shows the card again with some props changed, as when the page changed. */
    change: (changed: Partial<RunCardProps>) => change(changed),
  };
}

/** The errors event handlers throw from here on, which fail no test alone. */
function thrownErrors() {
  const errors: string[] = [];
  const listen = ({ message }: ErrorEvent) => errors.push(message);
  window.addEventListener("error", listen);
  unmounts.push(() => window.removeEventListener("error", listen));
  return errors;
}

/** How a field's outline is drawn: on focus it stands in for the field's border. */
function outlineStyle(field: ReturnType<RunCardPart["field"]>) {
  return field.evaluate((element) => getComputedStyle(element).outlineStyle);
}

describe("the destructive mark", () => {
  it("shows before Run on the head of a destructive tool's card, and on no other", async () => {
    const { card } = renderCard({ tool: { ...clearList, destructive: true } });

    await expect
      .poll(() => card.destructiveMark.textContent())
      .toBe("Destructive");
    const left = async (locator: typeof card.runButton) =>
      (await locator.boundingBox())?.x ?? Number.NaN;
    expect(await left(card.destructiveMark)).toBeLessThan(
      await left(card.runButton)
    );

    const other = renderCard({ tool: addItem }).card;
    await expect.poll(() => other.root.count()).toBe(1);
    expect(await other.destructiveMark.count()).toBe(0);
  });

  it("still lets Run run the tool", async () => {
    const { card, onRun } = renderCard({
      tool: { ...clearList, destructive: true },
    });

    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({});
  });
});

describe("Run", () => {
  it("runs at once when the tool takes nothing", async () => {
    const { card, onRun } = renderCard({ tool: clearList });

    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({});
    expect(await card.root.getAttribute("data-available")).toBe("true");
    expect(await card.argumentsToggle.count()).toBe(0);
  });

  it("opens the typed form first when an argument is required", async () => {
    const { card, onRun } = renderCard({ tool: addItem });

    await expect.poll(() => card.runButton.count()).toBe(1);
    expect(await card.field("text").count()).toBe(0);
    await card.runButton.click();

    await expect.poll(() => card.field("text").count()).toBe(1);
    expect(onRun).not.toHaveBeenCalled();

    await card.field("text").fill("Milk");
    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({ text: "Milk" });
  });

  it("runs at once, leaving its form closed, when every argument is optional", async () => {
    const { card, onRun } = renderCard({
      tool: {
        ...addItem,
        argumentsSchema: { ...addItem.argumentsSchema, required: [] },
      },
    });

    await card.runButton.click();

    expect(onRun).toHaveBeenCalledOnce();
    expect(await card.argumentsToggle.getAttribute("aria-expanded")).toBe(
      "false"
    );
  });

  it("says it asks for the arguments first, then that it runs", async () => {
    const { card } = renderCard({ tool: addItem });

    await expect
      .poll(() => card.runButton.getAttribute("title"))
      .toBe("Fill in the arguments, then run");
    await card.runButton.click();

    await expect
      .poll(() => card.runButton.getAttribute("title"))
      .toBe("Run addItem");
  });

  it("spins and is off while the last run is still running, and says so", async () => {
    const { card } = renderCard({
      tool: addItem,
      runs: [aRun({ toolName: addItem.name, status: "running" })],
    });

    await expect.poll(() => card.runButton.isDisabled()).toBe(true);
    expect(await card.runSpinner.count()).toBe(1);
    expect(await card.runButton.getAttribute("title")).toBe("Running…");
    expect(await card.progress.textContent()).toBe("Running…");
  });

  it("runs once however long Enter is held on it", async () => {
    const { card, onRun } = renderCard({ tool: clearList });
    await card.runButton.focus();

    await userEvent.keyboard("{Enter>5/}");

    expect(onRun).toHaveBeenCalledOnce();
  });

  it("lets a held Tab pass it", async () => {
    const { card } = renderCard({ tool: addItem });
    await card.argumentsToggle.focus();
    const focused = (locator: typeof card.runButton) =>
      locator.evaluate((element) => element.matches(":focus"));

    await userEvent.keyboard("{Tab}");
    expect(await focused(card.runButton)).toBe(true);
    await card.argumentsToggle.focus();
    await userEvent.keyboard("{Tab>2/}");

    expect(await focused(card.runButton)).toBe(false);
  });

  it("keeps the focus while it is off for a run", async () => {
    const { card } = renderCard({ tool: clearList, underWay: [{}] });

    await card.runButton.focus();

    await expect
      .poll(() => card.runButton.evaluate((button) => button.matches(":focus")))
      .toBe(true);
  });

  it("is not there, with its form, on an action whose Page Object isn't on the page", async () => {
    const { card } = renderCard({
      tool: { ...addItem, present: false, available: false },
    });

    await expect.poll(() => card.root.count()).toBe(1);
    expect(await card.root.getAttribute("data-available")).toBe("false");
    expect(await card.runButton.count()).toBe(0);
    expect(await card.argumentsToggle.count()).toBe(0);
    expect(await card.field("text").count()).toBe(0);
    expect(await card.reason.count()).toBe(0);
  });

  it("says why an action is unavailable, and stays runnable so the refusal can be checked", async () => {
    const { card, onRun } = renderCard({
      tool: { ...clearList, available: false, reason: "Nothing to clear" },
    });

    await expect.poll(() => card.reason.textContent()).toBe("Nothing to clear");
    expect(await card.reason.count()).toBe(1);
    expect(await card.root.getAttribute("data-available")).toBe("false");
    expect(await card.runButton.isDisabled()).toBe(false);

    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({});
  });

  it("says that an action is unavailable for no reason given", async () => {
    const { card } = renderCard({ tool: { ...clearList, available: false } });

    await expect.poll(() => card.reason.textContent()).toBe("No reason given.");
  });

  it("fades the card of an action that is not on the page, not of one that is unavailable", async () => {
    const opacityOf = ({ card }: ReturnType<typeof renderCard>) =>
      card.root.evaluate((form) => getComputedStyle(form).opacity);

    const unavailable = renderCard({ tool: { ...addItem, available: false } });
    await expect.poll(() => unavailable.card.root.count()).toBe(1);
    expect(await opacityOf(unavailable)).toBe("1");

    const absent = renderCard({
      tool: { ...clearList, present: false, available: false },
    });
    await expect.poll(() => absent.card.root.count()).toBe(1);
    expect(await opacityOf(absent)).toBe("0.6");
  });

  it("says why on a card without a head too", async () => {
    const { card } = renderCard({
      tool: { ...addItem, available: false, reason: "Nothing to add" },
      head: false,
    });

    await expect.poll(() => card.reason.textContent()).toBe("Nothing to add");
    expect(await card.reason.count()).toBe(1);
  });

  it("sits at the foot of an open form on a card without a head", async () => {
    const { card, onRun } = renderCard({ tool: addItem, head: false });

    await card.field("text").fill("Milk");
    await card.runButton.click();

    expect(await card.argumentsToggle.count()).toBe(0);
    expect(onRun).toHaveBeenCalledExactlyOnceWith({ text: "Milk" });
  });
});

describe("the types agents read", () => {
  const shapes: RunnableTool = {
    name: "ListPage.shapes",
    action: "shapes",
    description: "Take every schema shape.",
    present: true,
    available: true,
    argumentsSchema: {
      type: "object",
      properties: {
        value: { anyOf: [{ type: "string" }, { type: "number" }] },
        point: {
          type: "array",
          prefixItems: [{ type: "number" }, { type: "string" }],
          minItems: 2,
          maxItems: 2,
        },
        refs: { type: "array", items: { type: "string" } },
      },
      required: ["value", "point"],
    },
  };

  it("shows the signature and a JSON field's type the way the definition text writes them", async () => {
    const { card } = renderCard({ tool: shapes });

    await card.openArguments();

    await expect
      .poll(() => card.root.textContent())
      .toContain(
        "(value: string | number, point: [number, string], refs?: string[])"
      );
    const text = await card.root.textContent();
    expect(text).toContain("valuestring | number");
    expect(text).toContain("point[number, string]");
  });
});

describe("a destructured parameter", () => {
  const search: RunnableTool = {
    name: "SearchPage.search",
    action: "search",
    description: "Search.",
    present: true,
    available: true,
    argumentsSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "number" },
        order: { type: "string", enum: ["asc", "desc"] },
      },
      required: ["query", "order"],
    },
    // `search(query: string, { limit, order }: Options)`
    parameters: [
      { name: "query", optional: false, schema: { type: "string" } },
      {
        destructured: "object",
        optional: false,
        fields: [
          { name: "limit", optional: true, schema: { type: "number" } },
          {
            name: "order",
            optional: false,
            schema: { type: "string", enum: ["asc", "desc"] },
          },
        ],
      },
    ],
  };

  it("shows the pattern's shape and its fields in one unlabelled group, and runs with them as arguments of their own", async () => {
    const { card, onRun } = renderCard({ tool: search });

    await card.openArguments();

    await expect
      .poll(() => card.root.textContent())
      .toContain('(query: string, { limit?: number; order: "asc" | "desc" })');
    await expect.poll(() => card.field("limit").count()).toBe(1);
    const group = card.fieldGroup("limit");
    expect(await group.count()).toBe(1);
    expect(await group.locator("legend").count()).toBe(0);
    expect(await group.getAttribute("aria-label")).toBeNull();
    expect(await group.getByLabel("order", { exact: true }).count()).toBe(1);
    expect(await card.fieldGroup("query").count()).toBe(0);

    await card.run({ query: "milk", limit: 5, order: "desc" });

    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      query: "milk",
      limit: 5,
      order: "desc",
    });
  });
});

describe("a defaulted destructured parameter", () => {
  const save: RunnableTool = {
    name: "LoginPage.save",
    action: "save",
    description: "Save the credentials.",
    present: true,
    available: true,
    argumentsSchema: {
      type: "object",
      properties: {
        email: { type: "string" },
        password: { type: "string" },
      },
      required: [],
    },
    // `save({ email, password }: Credentials = defaults)`
    parameters: [
      {
        destructured: "object",
        optional: true,
        fields: [
          { name: "email", optional: false, schema: { type: "string" } },
          { name: "password", optional: false, schema: { type: "string" } },
        ],
      },
    ],
  };

  it("shows the group optional as a whole, and asks for its type's required fields once one is given", async () => {
    const { card } = renderCard({ tool: save });

    await card.openArguments();

    await expect
      .poll(() => card.root.textContent())
      .toContain("({ email: string; password: string }?)");
    const group = card.fieldGroup("email");
    expect(await group.textContent()).toBe("optionalemailstringpasswordstring");

    await card.fillJson('{ "email": "ann@example.com" }');

    await expect
      .poll(() => card.schemaErrors.allTextContents())
      .toEqual(["password: is required when email is given"]);
  });
});

describe("the typed form", () => {
  it("runs with text, integers, booleans, choices, lists and optional objects", async () => {
    const { card, onRun } = renderCard({ tool: addItem });

    await card.run({
      text: "Milk",
      copies: 3,
      urgent: true,
      priority: "high",
      details: { contact: "ann@example.com", tags: ["home", "weekly"] },
    });

    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      text: "Milk",
      copies: 3,
      urgent: true,
      priority: "high",
      details: { contact: "ann@example.com", tags: ["home", "weekly"] },
    });
  });

  it("reports where invalid JSON goes wrong, and Run is off", async () => {
    const { card } = renderCard({ tool: addItem });

    await card.fillJson('{\n  "text": "Eggs"\n  "copies": 2\n}');

    await expect
      .poll(() => card.jsonError.textContent())
      .toBe(
        "Invalid JSON at line 3, column 3: expected ',' or '}', found '\"'."
      );
    expect(await card.runButton.isDisabled()).toBe(true);
    expect(await card.formatButton.isDisabled()).toBe(true);
  });

  it("lists how the arguments break the schema, by path, until they're fixed", async () => {
    const { card, onRun } = renderCard({ tool: addItem });

    await card.fillJson(
      '{ "copies": 1.5, "priority": "urgent", "details": { "tags": ["home", 2] }, "note": "x" }'
    );

    await expect
      .poll(() => card.schemaErrors.allTextContents())
      .toEqual([
        "copies: must be an integer",
        "priority: must be one of low, normal, high",
        "details.tags[1]: must be a string",
        "note: is not supported",
        "text: is required",
      ]);
    expect(await card.runButton.isDisabled()).toBe(true);

    await card.jsonEditor.fill('{ "text": "Eggs", "priority": "high" }');
    await expect.poll(() => card.schemaErrors.count()).toBe(0);
    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      text: "Eggs",
      priority: "high",
    });
  });

  it("formats valid JSON", async () => {
    const { card } = renderCard({ tool: addItem });

    await card.fillJson('{"text":"Eggs","details":{"tags":["home"]}}');
    await card.formatButton.click();

    expect(await card.jsonEditor.inputValue()).toBe(
      '{\n  "text": "Eggs",\n  "details": {\n    "tags": [\n      "home"\n    ]\n  }\n}'
    );
  });

  it("runs with the arguments typed as JSON", async () => {
    const { card, onRun } = renderCard({ tool: addItem });

    await card.fillJson('{ "text": "Eggs", "copies": 2 }');
    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({ text: "Eggs", copies: 2 });
  });

  it("keeps the arguments when switching between Form and JSON", async () => {
    const { card } = renderCard({ tool: addItem });

    await card.fill({ text: "Milk" });
    await card.jsonSwitch.click();

    await expect
      .poll(async () =>
        JSON.parse((await card.jsonEditor.inputValue()) || "{}")
      )
      .toEqual({ text: "Milk" });
    expect(await card.jsonSwitch.getAttribute("aria-checked")).toBe("true");
    await card.jsonEditor.fill('{ "text": "Eggs" }');
    await card.formSwitch.click();
    expect(await card.field("text").inputValue()).toBe("Eggs");
    expect(await card.formSwitch.getAttribute("aria-checked")).toBe("true");
  });

  it("outlines the field being typed in", async () => {
    const { card } = renderCard({ tool: addItem });
    await card.fill({ text: "Milk" });

    await card.field("text").focus();

    expect(await outlineStyle(card.field("text"))).toBe("solid");
  });
});

describe("choices and defaults", () => {
  const order: RunnableTool = {
    name: "add_topping",
    action: "add_topping",
    present: true,
    available: true,
    argumentsSchema: {
      type: "object",
      properties: {
        size: { type: "string", enum: ["Small", "Medium", "Large"] },
        crust: { type: "string", enum: ["Thin", "Deep"], default: "Deep" },
        note: { type: "string", default: "none" },
        count: { type: "integer", default: 2 },
        sliced: { type: "boolean", default: true },
        extras: {
          type: "array",
          items: { type: "string", enum: ["Ham", "Corn"], default: "Corn" },
        },
      },
    },
  };
  const defaults = { crust: "Deep", note: "none", count: 2, sliced: true };

  /** The options a dropdown offers, read from its open list. */
  const optionsOf = async (card: RunCardPart, path: string) => {
    await card.field(path).click();
    await card.options(path).first().waitFor();
    const options = await card.options(path).allTextContents();
    await card.options(path).first().press("Escape");
    await expect.poll(() => card.options(path).count()).toBe(0);
    return options;
  };
  const chosen = (field: ReturnType<RunCardPart["field"]>) =>
    field.textContent();
  /** What assistive technology hears after a control's name and value. */
  const description = (field: ReturnType<RunCardPart["field"]>) =>
    field.evaluate((control) => {
      const id = control.getAttribute("aria-describedby");
      // The card's root is a shadow root, which keeps its ids to itself.
      const root = control.getRootNode() as ShadowRoot;
      return id && (root.getElementById(id)?.textContent ?? "nothing");
    });

  it("leaves a dropdown's options out of its label, and says when nothing is chosen", async () => {
    const { card } = renderCard({ tool: order, head: false });

    await expect.poll(() => chosen(card.field("size"))).toBe("Not set");
    expect(await optionsOf(card, "size")).toEqual([
      "Not set",
      "Small",
      "Medium",
      "Large",
    ]);
    expect(await card.root.textContent()).not.toContain("Small | Medium");
    expect(await description(card.field("size"))).toBe("optional");
  });

  it("starts on the stated defaults, marked as such, and runs with what it shows", async () => {
    const { card, onRun } = renderCard({ tool: order, head: false });

    await expect.poll(() => chosen(card.field("crust"))).toBe("Deep");
    expect(await card.field("note").inputValue()).toBe("none");
    expect(await card.field("count").inputValue()).toBe("2");
    expect(await card.field("sliced").isChecked()).toBe(true);
    expect(await description(card.field("crust"))).toBe("optional · default");
    expect(await description(card.field("note"))).toBe("optional · default");
    expect(await description(card.field("count"))).toBe("optional · default");
    expect(await description(card.field("sliced"))).toBe("default");

    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith(defaults);

    await card.jsonSwitch.click();
    expect(JSON.parse(await card.jsonEditor.inputValue())).toEqual(defaults);
  });

  it("shows the way back to a default once another value is given", async () => {
    const { card, onRun } = renderCard({ tool: order, head: false });

    await card.fill({ crust: "Thin", note: "", sliced: false });

    expect(await optionsOf(card, "crust")).toEqual([
      "Not set",
      "Thin",
      "Deep (default)",
    ]);
    expect(await description(card.field("crust"))).toBe("optional");
    expect(await card.field("note").getAttribute("placeholder")).toBe(
      "Default: none"
    );
    expect(await card.field("count").getAttribute("placeholder")).toBe(
      "Default: 2"
    );
    expect(await description(card.field("sliced"))).toBeNull();

    await card.runButton.click();
    // An emptied field is left out; an unticked box is not, since the tool would take it as ticked.
    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      crust: "Thin",
      count: 2,
      sliced: false,
    });

    await card.fill({ crust: "Deep" });
    expect(await chosen(card.field("crust"))).toBe("Deep");
  });

  it("leaves a dropdown out of the arguments when it is set back to Not set", async () => {
    const { card, onRun } = renderCard({ tool: order, head: false });

    await card.choose("crust", "Not set");
    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      note: "none",
      count: 2,
      sliced: true,
    });
  });

  it("promises no default for an emptied required field", async () => {
    const { card } = renderCard({
      tool: {
        ...order,
        argumentsSchema: { ...order.argumentsSchema, required: ["note"] },
      },
      head: false,
    });

    await expect.poll(() => card.field("note").inputValue()).toBe("none");
    expect(await card.field("note").getAttribute("placeholder")).toBeNull();
    expect(await description(card.field("note"))).toBe("default");
  });

  it("asks a required choice for one of its options, and has no note without a default", async () => {
    const { card, onRun } = renderCard({
      tool: {
        ...order,
        argumentsSchema: {
          type: "object",
          properties: {
            size: { type: "string", enum: ["Small", "Large"] },
            count: { type: "integer" },
            agreed: { type: "boolean" },
            gift: { type: "boolean" },
            tags: { type: "array", items: { type: "string" } },
          },
          required: ["size", "agreed"],
        },
      },
      head: false,
    });

    await expect.poll(() => chosen(card.field("size"))).toBe("Small");
    expect(await optionsOf(card, "size")).toEqual(["Small", "Large"]);
    expect(await description(card.field("size"))).toBeNull();
    expect(await description(card.field("gift"))).toBeNull();
    expect(await card.field("count").getAttribute("placeholder")).toBeNull();

    for (const box of ["agreed", "gift"]) {
      await card.field(box).check();
      await card.field(box).uncheck();
    }
    await card.root
      .getByRole("button", { name: "Add to tags", exact: true })
      .click();
    expect(await card.root.textContent()).toContain("tagsstring[]optional");
    await card.runButton.click();
    // Without a default, an unticked optional box is left out.
    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      size: "Small",
      agreed: false,
      tags: [""],
    });

    await card.fillJson("{}");
    await card.formSwitch.click();
    await expect.poll(() => chosen(card.field("size"))).toBe("Not set");
    expect(await optionsOf(card, "size")).toEqual([
      "Not set",
      "Small",
      "Large",
    ]);
  });

  it("shows what the JSON editor left out or got wrong as it will be sent", async () => {
    const { card, onRun } = renderCard({ tool: order, head: false });

    await card.fillJson('{ "crust": "Stuffed" }');
    await card.formSwitch.click();

    await expect
      .poll(() => chosen(card.field("crust")))
      .toBe('Not an option: "Stuffed"');
    expect(await card.field("sliced").isChecked()).toBe(false);
    expect(await description(card.field("sliced"))).toBe("Default: true");
    expect(onRun).not.toHaveBeenCalled();
  });

  it("keeps a value that is no option when its entry is picked again", async () => {
    const { card, onRun } = renderCard({ tool: order, head: false });

    await card.fillJson('{ "crust": "Stuffed" }');
    await card.formSwitch.click();
    await card.choose("crust", 'Not an option: "Stuffed"');
    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({ crust: "Stuffed" });
  });

  it("sends an option as the type it is, and tells apart two that print the same", async () => {
    const options = [1, "1", true, "true", null];
    const { card, onRun } = renderCard({
      tool: {
        ...order,
        argumentsSchema: {
          type: "object",
          properties: { level: { enum: options } },
          required: ["level"],
        },
      },
      head: false,
    });

    for (const [at, option] of options.entries()) {
      await card.field("level").click();
      await card.options("level").nth(at).click();
      await card.runButton.click();
      expect(onRun).toHaveBeenLastCalledWith({ level: option });
    }
  });

  it("is on an option when it opens again before it has faded out", async () => {
    const { card } = renderCard({ tool: order, head: false });
    const focused = page.locator("[role=option]:focus");

    await card.field("crust").press("ArrowDown");
    await expect.poll(() => focused.textContent()).toBe("Deep");
    await focused.press("Escape");
    await card.field("crust").press("ArrowDown");

    await expect.poll(() => focused.textContent()).toBe("Deep");
    await focused.press("ArrowUp");
    await expect.poll(() => focused.textContent()).toBe("Thin");
  });

  it("scrolls a long list inside a small window, open at the chosen option", async () => {
    const { innerWidth, innerHeight } = window;
    await browserPage.viewport(520, 320);
    onTestFinished(() => browserPage.viewport(innerWidth, innerHeight));
    const sauces = Array.from(
      { length: 26 },
      (_, at) =>
        `${String.fromCodePoint(97 + at)}. ${"slow-roasted ".repeat(8)}sauce`
    );
    const { card, onRun } = renderCard({
      tool: {
        ...order,
        argumentsSchema: {
          type: "object",
          properties: { sauce: { enum: sauces, default: sauces[20] } },
        },
      },
      head: false,
    });
    const boxOf = async (locator: ReturnType<RunCardPart["field"]>) => {
      const box = (await locator.boundingBox())!;
      return { ...box, bottom: box.y + box.height, right: box.x + box.width };
    };

    await card.field("sauce").click();
    const list = page.getByRole("listbox", { name: "sauce", exact: true });
    await list.waitFor();
    const inWindow = async () => {
      const [outer, option] = [
        await boxOf(list),
        await boxOf(card.options("sauce").nth(21)),
      ];
      return {
        fits:
          outer.x >= 0 &&
          outer.y >= 0 &&
          outer.right <= window.innerWidth &&
          outer.bottom <= window.innerHeight,
        shows: option.y >= outer.y && option.bottom <= outer.bottom,
        scrolls: await list.evaluate(
          ({ scrollHeight, clientHeight }) => scrollHeight > 3 * clientHeight
        ),
      };
    };
    await expect
      .poll(inWindow)
      .toEqual({ fits: true, shows: true, scrolls: true });

    await card.options("sauce").nth(21).press("z");
    await list.locator("[role=option]:focus").press("Enter");
    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith({ sauce: sauces[25] });
  });

  it("lines a dropdown's text and arrow up with a text field's text", async () => {
    const { card } = renderCard({ tool: order, head: false });
    await expect.poll(() => card.field("size").count()).toBe(1);

    const [select, input] = [card.field("size"), card.field("note")];
    const [selectBox, inputBox] = [
      (await select.boundingBox())!,
      (await input.boundingBox())!,
    ];
    expect([selectBox.x, selectBox.width, selectBox.height]).toEqual([
      inputBox.x,
      inputBox.width,
      inputBox.height,
    ]);
    const insets = await select.evaluate((trigger) => {
      const { left, right } = trigger.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(trigger.firstElementChild!);
      const arrow = trigger.querySelector("svg path")!.getBoundingClientRect();
      return [text.getBoundingClientRect().left - left, right - arrow.right];
    });
    const { textLeft } = await input.evaluate((field) => {
      const style = getComputedStyle(field);
      return {
        textLeft:
          Number.parseFloat(style.borderLeftWidth) +
          Number.parseFloat(style.paddingLeft),
      };
    });
    // The arrow's stroke reaches half a pixel past its path.
    for (const inset of insets)
      expect(Math.abs(inset - textLeft)).toBeLessThan(1);
  });

  it("starts a defaulted pattern's fields empty, naming their defaults", async () => {
    const limit = { type: "number", default: 10 } as const;
    const exact = { type: "boolean", default: false } as const;
    const sort = { type: "string", default: "" } as const;
    const { card, onRun } = renderCard({
      tool: {
        ...order,
        argumentsSchema: { type: "object", properties: { limit, exact, sort } },
        // `search({ limit = 10, exact = false, sort = "" }: Options = saved)`
        parameters: [
          {
            destructured: "object",
            optional: true,
            fields: [
              { name: "limit", optional: true, schema: limit },
              { name: "exact", optional: true, schema: exact },
              { name: "sort", optional: true, schema: sort },
            ],
          },
        ],
      },
      head: false,
    });

    await expect
      .poll(() => card.field("limit").getAttribute("placeholder"))
      .toBe("Default: 10");
    expect(await description(card.field("exact"))).toBe("Default: false");
    // Nothing to name in an empty text.
    expect(await card.field("sort").getAttribute("placeholder")).toBeNull();
    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({});
  });

  it("lists a list's choices in its label until a row's dropdown does", async () => {
    const { card } = renderCard({ tool: order, head: false });

    await expect
      .poll(() => card.root.textContent())
      .toContain("extras(Ham | Corn)[]optional+ Add");
    await card.root
      .getByRole("button", { name: "Add to extras", exact: true })
      .click();

    await expect.poll(() => chosen(card.field("extras 1"))).toBe("Corn");
    expect(await card.root.textContent()).toContain("extrasoptionalCorn+");
  });
});

describe("a map of labelled values", () => {
  const VALUES_DESCRIPTION =
    "The item's details, under labels you choose: text or numbers.";

  // A Page Object Tool whose `values`, a Record of strings or numbers,
  // compiles to a map.
  const addItem: RunnableTool = {
    name: "ListPage.addItem",
    action: "addItem",
    description: "Add an item with its details.",
    present: true,
    available: true,
    argumentsSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        count: {
          type: "integer",
          minimum: 1,
          description: "How many of the item to add.",
        },
        values: {
          type: "object",
          description: VALUES_DESCRIPTION,
          additionalProperties: {
            anyOf: [{ type: "string" }, { type: "number" }],
          },
          minProperties: 1,
          maxProperties: 254,
        },
      },
      required: ["title", "count"],
    },
  };

  async function openAddItem() {
    const rendered = renderCard({ tool: addItem });
    await rendered.card.fill({ title: "Milk", count: 5 });
    return { ...rendered, rows: rendered.card.valueRows("values") };
  }

  it("edits the map as rows, guessing each value's type as it is typed", async () => {
    const { card, onRun, rows } = await openAddItem();

    expect(await rows.description.textContent()).toBe(VALUES_DESCRIPTION);
    await rows.addButton.click();
    await rows.label(1).fill("item name");
    await rows.value(1).fill("Milk");
    await rows.addButton.click();
    await rows.label(2).fill("quantity");
    await rows.value(2).fill("2");
    await rows.addButton.click();
    await rows.label(3).fill("zip");
    await rows.value(3).fill("02134");

    await expect.poll(() => rows.typeState(1)).toBe("auto · text");
    expect(await rows.typeState(2)).toBe("auto · number");
    // A leading zero is kept: the value stays text.
    expect(await rows.typeState(3)).toBe("auto · text");
    expect(await rows.count.textContent()).toBe("3 / 254");

    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      title: "Milk",
      count: 5,
      values: { "item name": "Milk", quantity: 2, zip: "02134" },
    });
  });

  it("keeps a fixed type while the value changes", async () => {
    const { card, onRun, rows } = await openAddItem();

    await rows.addButton.click();
    await rows.label(1).fill("code");
    await rows.value(1).fill("7");
    // The guess is number; a click fixes the other type.
    await rows.type(1).click();
    await expect.poll(() => rows.typeState(1)).toBe("text");
    await rows.value(1).fill("42");

    expect(await rows.typeState(1)).toBe("text");
    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ values: { code: "42" } })
    );
  });

  it("flags a value that is not a number under a fixed number type, and doesn't run", async () => {
    const { card, onRun, rows } = await openAddItem();

    await rows.addButton.click();
    await rows.label(1).fill("quantity");
    await rows.value(1).fill("Milk");
    await rows.type(1).click();

    await expect.poll(() => rows.typeState(1)).toBe("number");
    expect(await rows.problem(1).textContent()).toBe("Not a number.");
    await expect.poll(() => card.runButton.isDisabled()).toBe(true);

    await rows.value(1).fill("3");
    await expect.poll(() => card.runButton.isDisabled()).toBe(false);
    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ values: { quantity: 3 } })
    );
  });

  it("flags a missing or repeated label, and doesn't run", async () => {
    const { card, onRun, rows } = await openAddItem();

    await rows.fill({ name: "Milk" });
    await rows.addButton.click();
    await rows.value(2).fill("Eggs");
    await expect.poll(() => rows.problem(2).textContent()).toBe("Add a label.");
    await rows.label(2).fill("name");

    await expect
      .poll(() => rows.problem(2).textContent())
      .toBe("This label is already used.");
    await expect.poll(() => card.runButton.isDisabled()).toBe(true);
    await rows.removeButton(2).click();
    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ values: { name: "Milk" } })
    );
  });

  it("leaves the map out while no row is filled", async () => {
    const { card, onRun, rows } = await openAddItem();

    await rows.addButton.click();
    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      title: "Milk",
      count: 5,
    });
  });

  it("adds a row on Enter in the last value, and removes an empty one on Backspace", async () => {
    const { rows } = await openAddItem();

    await rows.addButton.click();
    await rows.label(1).press("Enter");
    await rows.value(1).fill("Milk");
    await rows.value(1).press("Enter");
    await expect.poll(() => rows.rows().count()).toBe(2);
    await rows.label(2).press("Backspace");

    await expect.poll(() => rows.rows().count()).toBe(1);
  });

  it("outlines the value being typed in", async () => {
    const { rows } = await openAddItem();
    await rows.addButton.click();

    await rows.value(1).focus();

    expect(await outlineStyle(rows.value(1))).toBe("solid");
  });

  it("keeps the rows and the JSON editor in step", async () => {
    const { card, rows } = await openAddItem();

    await rows.fill({ name: "Milk", count: 2 });
    await card.jsonSwitch.click();
    await expect
      .poll(async () =>
        JSON.parse((await card.jsonEditor.inputValue()) || "{}")
      )
      .toEqual({
        title: "Milk",
        count: 5,
        values: { name: "Milk", count: 2 },
      });
    await card.jsonEditor.fill(
      '{ "title": "Milk", "count": 5, "values": { "code": "7", "count": 3 } }'
    );
    await card.formSwitch.click();

    expect(await rows.label(1).inputValue()).toBe("code");
    expect(await rows.value(1).inputValue()).toBe("7");
    // A string that reads as a number comes back fixed to text.
    expect(await rows.typeState(1)).toBe("text");
    expect(await rows.typeState(2)).toBe("auto · number");
  });

  it("names a map value of the wrong type by its label", async () => {
    const { card } = await openAddItem();

    await card.jsonSwitch.click();
    await card.jsonEditor.fill(
      '{ "title": "Milk", "count": 5, "values": { "zip": true } }'
    );

    await expect
      .poll(() => card.schemaErrors.allTextContents())
      .toEqual(["values.zip: must be a string or a number"]);
  });
});

it.each([undefined, "child"])(
  "preselects and runs the single rooted instance at %s",
  async (childPath) => {
    const name = childPath ? "Child.open" : "Shell.open";
    const tool = {
      className: childPath ? "Child" : "Shell",
      methodName: "open",
      name,
      rooted: true,
      inputSchema: { type: "object" as const },
      parameters: [
        { name: "ref", optional: false, schema: { type: "string" as const } },
        { name: "args", optional: true, schema: { type: "object" as const } },
      ],
    };
    const registration = {
      id: "Shell",
      instance: {},
      tools: [tool],
      manifest: { className: "Shell", tools: [], members: [], components: [] },
      memberObservations: [],
      presentPaths: [""],
      rootMemberPaths: [],
    };
    const runnable = listRunnableTools(
      [registration],
      [{ ...tool, available: true }]
    ).get(name)!;
    const instance = anItem(childPath ? "Shell.child" : "Shell", {
      id: "po8",
      ref: "e8",
      label: "Menu",
    });
    const { card, onRun } = renderCard({ tool: runnable, items: [instance] });
    await card.run();
    expect(onRun).toHaveBeenCalledWith({ id: "po8", args: {} }, instance);
  }
);

describe("a rooted action", () => {
  it("says what stands in the way of the item it runs on, not of another item", async () => {
    // The tool's own reason is the first item's, as the registry gives it.
    const tool = { ...rename, available: false, reason: "Item 0 is covered." };
    const covered = { ...milk, available: false, reason: "Item 0 is covered." };
    const locked = { ...eggs, available: false, reason: "Item 1 is locked." };
    const { card } = renderCard({
      tool,
      item: locked,
      items: [covered, locked],
    });

    await expect
      .poll(() => card.reason.textContent())
      .toBe("Item 1 is locked.");
  });

  it("runs on the item picked", async () => {
    const { card, onRun } = renderCard({ tool: rename, items: [milk, eggs] });

    await card.run({ text: "Oat milk" }, { item: "Eggs" });

    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po6", args: { text: "Oat milk" } },
      eggs
    );
  });

  it("names each item's chip by the item's name and label", async () => {
    const { card } = renderCard({ tool: rename, items: [milk, eggs] });

    await card.openArguments();

    await expect
      .poll(() =>
        card.root.getByRole("radio", { name: "[1] Eggs", exact: true }).count()
      )
      .toBe(1);
  });

  it("cuts a long item label to its chip, naming it in full on hover", async () => {
    // Wider than the card, which takes the page's width.
    const label =
      "Aleksandra Wiśniewska-Kowalczyk — Senior Product Design Engineer, Platform Infrastructure €12345678.90 · ".repeat(
        4
      );
    const long = anItem("ListPage.items[2]", { id: "po9", ref: "e9", label });
    const { card } = renderCard({ tool: rename, items: [milk, long] });

    await card.openArguments();

    const chip = card.items.filter({ hasText: label });
    const shown = chip.getByTitle(label, { exact: true });
    await expect.poll(() => shown.count()).toBe(1);
    // Cut on one line, not wrapped out of the chip.
    expect(
      await shown.evaluate((text) => text.scrollWidth > text.clientWidth)
    ).toBe(true);
    const [chipBox, formBox] = await Promise.all([
      chip.boundingBox(),
      card.root.boundingBox(),
    ]);
    expect(chipBox!.x + chipBox!.width).toBeLessThanOrEqual(
      formBox!.x + formBox!.width
    );
  });

  it("is off once its form is open with no item on the page", async () => {
    const { card, onRun } = renderCard({ tool: rename, items: [] });

    await card.runButton.click();

    await expect.poll(() => card.runButton.isDisabled()).toBe(true);
    expect(await card.runButton.getAttribute("title")).toBe(
      "No item on the page to run on"
    );
    expect(await card.root.textContent()).toContain(
      "No items are on the page."
    );
    expect(onRun).not.toHaveBeenCalled();
  });

  it("is off for the item a run waits for its turn on, and on for another", async () => {
    const { card, onRun } = renderCard({
      tool: rename,
      items: [milk, eggs],
      underWay: [{ item: milk }],
    });
    await card.fill({ text: "Oat milk" });
    await expect
      .poll(() => card.progress.textContent())
      .toBe("Waiting for its turn…");
    expect(await card.runButton.isDisabled()).toBe(true);

    await card.pickItem("Eggs");
    await card.runButton.click();

    expect(await card.progress.count()).toBe(0);
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po6", args: { text: "Oat milk" } },
      eggs
    );
  });

  it("runs at once on the view's item when the action takes nothing", async () => {
    const { card, onRun } = renderCard({
      tool: { ...rename, argumentsSchema: { type: "object", properties: {} } },
      item: milk,
      items: [milk, eggs],
    });

    await card.runButton.click();

    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po3", args: {} },
      milk
    );
  });

  it("runs on the view's item without a picker", async () => {
    const { card, onRun } = renderCard({
      tool: rename,
      item: milk,
      items: [milk, eggs],
    });

    await card.run({ text: "Oat milk" });

    expect(await card.items.count()).toBe(0);
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po3", args: { text: "Oat milk" } },
      milk
    );
  });
});

describe("a rooted action's picker", () => {
  const jam = anItem("ListPage.items[2]", {
    id: "po9",
    ref: "e9",
    label: "Jam",
  });
  const refused = { available: false, reason: "Someone is editing it" };
  const runs = { available: true };

  it("starts on the first item that can run, and stays there when that changes", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [
        { ...milk, ...refused },
        { ...eggs, ...runs },
        { ...jam, ...runs },
      ],
      head: false,
    });
    await expect.poll(() => card.pickedItem.textContent()).toBe("[1]Eggs");

    change({
      items: [
        { ...milk, ...runs },
        { ...eggs, ...refused },
        { ...jam, ...runs },
      ],
    });

    await expect
      .poll(() => card.reason.textContent())
      .toBe("Someone is editing it");
    expect(await card.pickedItem.textContent()).toBe("[1]Eggs");
  });

  it("starts on the first item when none can run", async () => {
    const { card } = renderCard({
      tool: { ...rename, available: false },
      items: [
        { ...milk, ...refused },
        { ...eggs, ...refused },
      ],
      head: false,
    });

    await expect.poll(() => card.pickedItem.textContent()).toBe("[0]Milk");
    expect(await card.reason.textContent()).toBe("Someone is editing it");
  });

  it("chooses where it starts when the form opens, not before", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [
        { ...milk, ...runs },
        { ...eggs, ...runs },
      ],
    });
    await expect.poll(() => card.root.count()).toBe(1);
    // Milk goes while nobody has seen it marked.
    change({
      items: [
        { ...eggs, ...refused },
        { ...jam, ...runs },
      ],
    });
    await card.openArguments();

    await expect.poll(() => card.pickedItem.textContent()).toBe("[2]Jam");
    expect(await card.goneItem.count()).toBe(0);
  });

  it("is one Tab stop, on the picked item, whose arrow keys, Home and End move the pick", async () => {
    const { card } = renderCard({
      tool: rename,
      items: [milk, eggs, jam],
      head: false,
    });
    const stops = () =>
      card.items.evaluateAll((items) =>
        items.map((item) => (item as HTMLElement).tabIndex)
      );
    const press = async (key: string) => {
      await card.pickedItem.press(key);
      const focused = await card.pickedItem.evaluate(
        (item) => (item.getRootNode() as Document).activeElement === item
      );
      return [await card.pickedItem.textContent(), focused];
    };
    await expect.poll(stops).toEqual([0, -1, -1]);

    expect(await press("ArrowRight")).toEqual(["[1]Eggs", true]);
    expect(await stops()).toEqual([-1, 0, -1]);
    expect(await press("ArrowDown")).toEqual(["[2]Jam", true]);
    expect(await press("ArrowRight")).toEqual(["[0]Milk", true]);
    expect(await press("ArrowLeft")).toEqual(["[2]Jam", true]);
    expect(await press("ArrowUp")).toEqual(["[1]Eggs", true]);
    expect(await press("End")).toEqual(["[2]Jam", true]);
    expect(await press("Home")).toEqual(["[0]Milk", true]);
    // A modified arrow is the browser's, and other keys pick nothing.
    expect(await press("Alt+ArrowRight")).toEqual(["[0]Milk", true]);
    expect(await press("Control+ArrowRight")).toEqual(["[0]Milk", true]);
    expect(await press("Meta+ArrowRight")).toEqual(["[0]Milk", true]);
    expect(await press("Shift+ArrowRight")).toEqual(["[0]Milk", true]);
    await press("End");
    expect(await press("a")).toEqual(["[2]Jam", true]);
  });

  it("keeps the focus on the picked item when an earlier one leaves the page", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [milk, eggs, jam],
      head: false,
    });
    await card.pickedItem.press("ArrowRight");

    change({
      items: [
        { ...eggs, path: milk.path, name: milk.name },
        { ...jam, path: eggs.path, name: eggs.name },
      ],
    });

    await expect.poll(() => card.items.count()).toBe(2);
    await expect.poll(() => card.pickedItem.textContent()).toBe("[0]Eggs");
    expect(
      await card.pickedItem.evaluate(
        (item) => (item.getRootNode() as Document).activeElement === item
      )
    ).toBe(true);
  });

  it("moves the focus to its Tab stop when the focused item leaves the page, and picks nothing", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [milk, eggs, jam],
      head: false,
    });
    const focused = () =>
      card.root.evaluate(
        (root) => (root.getRootNode() as Document).activeElement?.textContent
      );
    await card.pickedItem.press("ArrowRight");
    expect(await focused()).toBe("[1]Eggs");

    change({ items: [milk, jam] });

    await expect.poll(() => card.goneItem.count()).toBe(1);
    expect(await focused()).toBe("[0]Milk");
    expect(await card.pickedItem.count()).toBe(0);
  });

  it("leaves the focus where it is when an item leaves that did not have it", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [milk, eggs, jam],
      head: false,
    });
    await card.pickItem("Eggs");
    const hasFocus = (locator: typeof card.runButton) =>
      locator.evaluate(
        (element) =>
          (element.getRootNode() as Document).activeElement === element
      );
    await card.field("text").focus();

    change({ items: [milk, jam] });

    await expect.poll(() => card.goneItem.count()).toBe(1);
    expect(await hasFocus(card.field("text"))).toBe(true);

    // On an item that is not the Tab stop, too.
    await card.items.nth(1).focus();
    change({ items: [milk, jam, eggs] });
    await expect.poll(() => card.goneItem.count()).toBe(0);
    expect(await hasFocus(card.items.nth(1))).toBe(true);
  });

  it("keeps the arrow keys from scrolling, and leaves other keys to the browser", async () => {
    const { card } = renderCard({
      tool: rename,
      items: [milk, eggs],
      head: false,
    });
    const errors = thrownErrors();
    const kept: string[] = [];
    const listen = ({ key, defaultPrevented }: KeyboardEvent) => {
      if (defaultPrevented) kept.push(key);
    };
    window.addEventListener("keydown", listen);
    unmounts.push(() => window.removeEventListener("keydown", listen));

    for (const key of ["ArrowDown", "a", "Shift+ArrowDown"])
      await card.pickedItem.press(key);

    expect(kept).toEqual(["ArrowDown"]);
    expect(errors).toEqual([]);
  });

  it("highlights the item under the pointer, on a card that is told how", async () => {
    const onHover = vi.fn();
    const errors = thrownErrors();
    const { card, change } = renderCard({
      tool: rename,
      items: [milk, eggs],
      head: false,
    });
    await card.items.first().hover();
    await card.runButton.hover();
    expect(errors).toEqual([]);

    change({ onHover });
    await card.items.nth(1).hover();
    await expect
      .poll(() => onHover.mock.calls)
      .toEqual([[{ path: "ListPage.items[1]" }]]);
    await card.runButton.hover();
    await expect.poll(() => onHover.mock.lastCall).toEqual([undefined]);
  });

  it("is a Tab stop on its first item once the picked one is gone", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [milk, eggs, jam],
      head: false,
    });
    await card.pickItem("Eggs");

    change({ items: [milk, jam] });

    await expect.poll(() => card.goneItem.count()).toBe(1);
    expect(
      await card.items.evaluateAll((items) =>
        items.map((item) => (item as HTMLElement).tabIndex)
      )
    ).toEqual([0, -1]);
  });
});

describe("a rooted action, once the items on the page change", () => {
  const jam = anItem("ListPage.items[2]", {
    id: "po9",
    ref: "e9",
    label: "Jam",
  });
  // The same items one place up, as when Milk went.
  const eggsFirst = { ...eggs, path: "ListPage.items[0]", name: "[0]" };
  const jamSecond = { ...jam, path: "ListPage.items[1]", name: "[1]" };

  it("still runs on the item picked when it moved", async () => {
    const { card, onRun, change } = renderCard({
      tool: rename,
      items: [milk, eggs, jam],
    });
    await card.fill({ text: "Oat milk" });
    await card.pickItem("Eggs");

    change({ items: [eggsFirst, jamSecond] });

    await expect.poll(() => card.items.count()).toBe(2);
    expect(await card.pickedItem.textContent()).toBe("[0]Eggs");
    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po6", args: { text: "Oat milk" } },
      eggsFirst
    );
  });

  it("still runs on the first item, marked before any pick, when another comes in before it", async () => {
    const { card, onRun, change } = renderCard({
      tool: rename,
      items: [eggsFirst],
    });
    await card.fill({ text: "Oat milk" });

    change({ items: [milk, eggs] });

    await expect.poll(() => card.items.count()).toBe(2);
    expect(await card.pickedItem.textContent()).toBe("[1]Eggs");
    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po6", args: { text: "Oat milk" } },
      eggs
    );
  });

  it("says the item picked is gone, and runs only once another is picked", async () => {
    const { card, onRun, change } = renderCard({
      tool: rename,
      items: [milk, eggs, jam],
    });
    await card.fill({ text: "Oat milk" });
    await card.pickItem("Eggs");
    expect(await card.goneItem.count()).toBe(0);
    // A screen reader can miss what a region says as the region appears.
    const region = card.root.getByRole("status", { name: "Picked instance" });
    const width = async () => (await region.boundingBox())!.width;
    expect(await width()).toBeLessThanOrEqual(1);

    change({ items: [milk, jamSecond] });

    await expect
      .poll(() => card.goneItem.textContent())
      .toBe("Eggs is no longer on the page. Pick another instance.");
    expect(await width()).toBeGreaterThan(100);
    expect(await card.pickedItem.count()).toBe(0);
    expect(await card.runButton.isDisabled()).toBe(true);
    expect(await card.runButton.getAttribute("title")).toBe(
      "Pick an instance, then run"
    );

    await card.pickItem("Jam");
    await card.runButton.click();
    expect(await card.goneItem.count()).toBe(0);
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po9", args: { text: "Oat milk" } },
      jamSecond
    );
  });

  it("names an item picked that shows no text by its place once it is gone", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [milk, { ...eggs, label: "" }],
    });
    await card.openArguments();
    await card.pickItem("[1]");

    change({ items: [milk] });

    await expect
      .poll(() => card.goneItem.textContent())
      .toBe("[1] is no longer on the page. Pick another instance.");
  });

  it("asks to pick again after a page load gave every item a new id, and does not call a listed one gone", async () => {
    const { card, onRun, change } = renderCard({
      tool: rename,
      items: [milk, eggs],
    });
    await card.fill({ text: "Oat milk" });
    const milkAgain = { ...milk, id: "po13", ref: "e13" };

    change({ items: [milkAgain, { ...eggs, id: "po16", ref: "e16" }] });

    await expect
      .poll(() => card.goneItem.textContent())
      .toBe(
        "The page changed, and the Milk listed now may be another one. Pick an instance again."
      );
    expect(await card.runButton.isDisabled()).toBe(true);

    await card.pickItem("Milk");
    await card.runButton.click();
    expect(await card.goneItem.count()).toBe(0);
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po13", args: { text: "Oat milk" } },
      milkAgain
    );
  });

  it("does not call an item that shows no text gone while another is in its place", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [{ ...milk, label: "" }, eggs],
    });
    await card.openArguments();

    change({ items: [eggsFirst] });

    await expect
      .poll(() => card.goneItem.textContent())
      .toBe(
        "The page changed, and the [0] listed now may be another one. Pick an instance again."
      );
  });

  it("names an item that is gone by the text it showed last", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [milk, eggs],
    });
    await card.openArguments();
    await card.pickItem("Eggs");

    change({ items: [milk, { ...eggs, label: "Oat eggs" }] });
    await expect.poll(() => card.pickedItem.textContent()).toBe("[1]Oat eggs");
    change({ items: [milk] });

    await expect
      .poll(() => card.goneItem.textContent())
      .toBe("Oat eggs is no longer on the page. Pick another instance.");
  });

  it("shows the last run on the item picked, not the one on the item that was in its place", async () => {
    const { card, change } = renderCard({
      tool: rename,
      items: [milk, eggs],
      runs: [
        aRun({
          toolName: rename.name,
          item: milk,
          status: "failed",
          error: "No.",
        }),
        aRun({ toolName: rename.name, item: eggs }),
      ],
    });
    await card.openArguments();
    await card.pickItem("Eggs");

    change({ items: [eggsFirst] });

    await expect.poll(() => card.items.count()).toBe(1);
    expect(await card.lastResult.textContent()).toContain("Succeeded");
  });

  it("shows an earlier page's last run by the item's place, since a page load gives new ids", async () => {
    const { card } = renderCard({
      tool: rename,
      items: [milk, eggs],
      runs: [
        aRun({
          toolName: rename.name,
          item: { ...eggs, id: milk.id },
          status: "failed",
          error: "No.",
          earlierDocument: true,
        }),
        aRun({
          toolName: rename.name,
          item: { ...milk, id: "po1" },
          earlierDocument: true,
        }),
        // One whose item the panel never knew.
        aRun({ toolName: rename.name, earlierDocument: true }),
      ],
    });

    await expect
      .poll(() => card.lastResult.textContent())
      .toContain("Succeeded");
  });

  it("still runs on the item its view was opened on, showing the picker once another is in its place", async () => {
    const { card, onRun, change } = renderCard({
      tool: rename,
      item: eggs,
      items: [milk, eggs, jam],
    });
    await card.fill({ text: "Oat milk" });
    expect(await card.items.count()).toBe(0);

    change({ item: jamSecond, items: [eggsFirst, jamSecond] });

    await expect.poll(() => card.pickedItem.textContent()).toBe("[0]Eggs");
    await card.runButton.click();
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po6", args: { text: "Oat milk" } },
      eggsFirst
    );
  });

  it("says the item its view was opened on is gone, and does not run on the one in its place", async () => {
    const { card, onRun, change } = renderCard({
      tool: { ...rename, argumentsSchema: { type: "object", properties: {} } },
      item: eggs,
      items: [milk, eggs, jam],
    });
    await expect.poll(() => card.runButton.count()).toBe(1);

    change({ item: jamSecond, items: [milk, jamSecond] });
    await expect
      .poll(() => card.runButton.getAttribute("title"))
      .toBe("Fill in the arguments, then run");
    await card.runButton.click();

    await expect
      .poll(() => card.goneItem.textContent())
      .toBe("Eggs is no longer on the page. Pick another instance.");
    expect(await card.runButton.isDisabled()).toBe(true);
    expect(onRun).not.toHaveBeenCalled();
  });

  it("runs on a view's item that was not on the page when the view opened", async () => {
    const { card, onRun, change } = renderCard({ tool: rename, items: [] });

    change({ item: milk, items: [milk, eggs] });
    await card.run({ text: "Oat milk" });

    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po3", args: { text: "Oat milk" } },
      milk
    );
  });

  it("runs on the Page Object a view shows under one name when it left the page and came back", async () => {
    const dialog = anItem("ListPage.dialog", {
      id: "po3",
      ref: "e3",
      label: "",
    });
    const again = { ...dialog, id: "po6", ref: "e6" };
    const { card, onRun, change } = renderCard({
      tool: rename,
      item: dialog,
      items: [dialog],
    });
    await card.fill({ text: "Oat milk" });

    change({ item: again, items: [again] });
    await card.runButton.click();

    expect(await card.items.count()).toBe(0);
    expect(onRun).toHaveBeenCalledExactlyOnceWith(
      { id: "po6", args: { text: "Oat milk" } },
      again
    );
  });
});

describe("the last result", () => {
  it("takes no room in the card before the first one", async () => {
    const { card } = renderCard({
      tool: { ...clearList, description: undefined },
    });

    const outer = (await card.root.boundingBox())!;
    const run = (await card.runButton.boundingBox())!;

    // The card is as deep under Run as above it.
    expect(outer.height - run.height).toBeCloseTo(2 * (run.y - outer.y));
    // A screen reader can miss what a region says as the region appears.
    const region = card.root.getByRole("status", { name: "Last result" });
    expect(await region.count()).toBe(1);
  });

  it("shows across the card, under Run", async () => {
    const { card } = renderCard({ tool: clearList, runs: [aRun()] });

    const run = (await card.runButton.boundingBox())!;
    const result = (await card.lastResult.boundingBox())!;

    expect(result.y).toBeGreaterThan(run.y + run.height);
    expect(result.width).toBeGreaterThan(run.width);
  });

  it("shows a success's duration and Interactions, its child runs' too, leaving its result to Runs", async () => {
    const { card } = renderCard({
      tool: addItem,
      runs: [
        aRun({
          durationMs: 320,
          result: '{ "added": "Milk" }',
          interactions: [anInteraction()],
          children: [aChildRun({ interactions: [anInteraction()] })],
        }),
      ],
    });

    await expect
      .poll(() => card.lastResult.textContent())
      .toContain("Succeeded · 320 ms · 2 interactions");
    expect(await card.lastResult.getByRole("button").count()).toBe(1);
  });

  it("shows a failure's duration and error", async () => {
    const { card } = renderCard({
      tool: addItem,
      runs: [
        aRun({
          status: "failed",
          durationMs: 1004,
          error: "Timeout 1000ms exceeded.",
        }),
      ],
    });

    await expect
      .poll(() => card.lastResult.textContent())
      .toContain("Failed · 1.0 s");
    expect(await card.lastResult.textContent()).toContain(
      "Timeout 1000ms exceeded."
    );
  });

  it("shows a failure's error as Playwright wrote it, a line each", async () => {
    const error =
      'page.goto: Cannot navigate to invalid URL\nCall log:\n  - navigating to "/shop.html", waiting until "load"';
    const { card } = renderCard({
      tool: addItem,
      runs: [aRun({ status: "failed", durationMs: 12, error })],
    });

    await expect.poll(() => card.lastResult.textContent()).toContain("Failed");
    // What shows, not what the element holds: innerText follows the CSS
    // that would otherwise join the lines into one.
    expect(
      await card.lastResult.evaluate(
        (status) => (status as HTMLElement).innerText
      )
    ).toContain(error);
  });

  it("shows ayme's note under a failure's error, and none without one", async () => {
    const note =
      "ayme does not apply your Playwright config's baseURL to a browser it attaches to. Use a full URL, or start the Session with ayme open.";
    const { card } = renderCard({
      tool: addItem,
      runs: [
        aRun({
          status: "failed",
          durationMs: 12,
          error: "page.goto: Cannot navigate to invalid URL",
          note,
        }),
      ],
    });

    await expect.poll(() => card.lastResultNote.textContent()).toBe(note);
  });

  it("shows no note under a failure's error that has none", async () => {
    const { card } = renderCard({
      tool: addItem,
      runs: [aRun({ status: "failed", durationMs: 12, error: "No." })],
    });

    await expect.poll(() => card.lastResult.textContent()).toContain("No.");
    expect(await card.lastResultNote.count()).toBe(0);
  });

  it("shows no duration for a run a reload cut short", async () => {
    const reloaded = aRun({
      status: "failed",
      error: "The page reloaded before the run returned.",
    });
    delete reloaded.durationMs;
    const { card } = renderCard({ tool: addItem, runs: [reloaded] });

    await expect
      .poll(() => card.lastResult.textContent())
      .toBe("FailedThe page reloaded before the run returned.");
  });

  it.each<[string, Partial<RunCardProps>]>([
    ["waits for its turn", { underWay: [{}] }],
    [
      "runs",
      { runs: [aRun({ id: "2", status: "running" }), aRun({ id: "1" })] },
    ],
  ])("stays, set back, while the next run %s", async (_, next) => {
    const { card } = renderCard({ tool: clearList, runs: [aRun()], ...next });

    await expect
      .poll(() => card.lastResult.textContent())
      .toContain("Succeeded");
    // Out of a screen reader's way, which hears only what the next run does.
    expect(await card.lastResult.getAttribute("inert")).toBe("");
    expect(
      await card.lastResult.evaluate(
        (result) => getComputedStyle(result).opacity
      )
    ).toBe("0.5");
    expect(await card.runSpinner.count()).toBe(1);
  });

  it("links to the last successful run in Runs", async () => {
    const { card, onShowRun } = renderCard({
      tool: addItem,
      runs: [
        aRun({ id: "3", status: "failed", error: "No." }),
        aRun({ id: "2" }),
        aRun({ id: "1" }),
      ],
    });

    await card.lastSuccessLink.click();

    expect(await card.lastSuccessLink.textContent()).toBe("Last success ›");
    expect(onShowRun).toHaveBeenCalledExactlyOnceWith("2");
  });

  it("is the last run on the item picked", async () => {
    const { card } = renderCard({
      tool: rename,
      items: [milk, eggs],
      runs: [
        aRun({
          toolName: rename.name,
          item: eggs,
          status: "failed",
          error: "Gone.",
        }),
        aRun({ toolName: rename.name, item: milk }),
      ],
    });

    await card.openArguments();
    await expect
      .poll(() => card.lastResult.textContent())
      .toContain("Succeeded");
    await card.pickItem("Eggs");
    await expect.poll(() => card.lastResult.textContent()).toContain("Failed");
  });
});
