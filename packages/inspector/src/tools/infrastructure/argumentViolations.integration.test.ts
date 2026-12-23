import type { Locator, Page } from "@playwright/test";
import { ayme } from "@ayme-dev/ayme";
import { createPage, selectors } from "@ayme-dev/playwright-lite";
import type {
  InspectorCommandResult,
  InspectorState,
} from "@ayme-dev/ayme/inspector";
import {
  createNodeHost,
  inspectorPortOf,
  observePageObjects,
  registerCompiledPom,
  type InspectorPort,
  type NamedToolParameter,
  type ToolManifest,
} from "@ayme-dev/ayme/internal";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ToolArguments } from "../../runs/domain";
import { listRunnableTools } from "../domain/runnableTools";
import { argumentViolationsOf } from "./argumentViolations";

// Integration tests: what the run card says of a call's arguments is what
// the runtime it runs against refuses the same call with, so neither side
// can keep a rule of its own.

const text = (name: string): NamedToolParameter => ({
  name,
  optional: false,
  schema: { type: "string" },
});

/** The actions both a page and an item of it have. */
const actionsOf = (className: string): ToolManifest[] => [
  {
    methodName: "save",
    toolName: `${className}.save`,
    // `save(title: string, { email, password }: Credentials = defaults)`
    parameters: [
      text("title"),
      {
        destructured: "object",
        optional: true,
        fields: [text("email"), text("password")],
      },
    ],
  },
  {
    methodName: "tag",
    toolName: `${className}.tag`,
    // `tag([first, ...more]: [string, string, ...string[]] = ["a", "b"], ...others: string[])`
    parameters: [
      {
        destructured: "array",
        optional: true,
        fields: [
          text("first"),
          {
            name: "more",
            optional: false,
            schema: { type: "array", items: { type: "string" }, minItems: 1 },
            rest: true,
          },
        ],
      },
      {
        name: "others",
        optional: false,
        schema: { type: "array", items: { type: "string" } },
        rest: true,
      },
    ],
  },
];

class Row {
  constructor(readonly root: Locator) {}
  save() {}
  tag() {}
}
// Its declared root is what makes its tools take `{ id, args }`.
ayme({ root: (self: Row) => self.root })(Row);

class FormPage {
  readonly rows;
  constructor(page: Page) {
    this.rows = [new Row(page.locator("li"))];
  }
  save() {}
  tag() {}
}
registerCompiledPom(FormPage, {
  className: "FormPage",
  members: [
    {
      memberName: "rows",
      kind: "component",
      access: "field",
      componentClassName: "Row",
      collection: true,
    },
  ],
  tools: actionsOf("FormPage"),
  components: [{ className: "Row", members: [], tools: actionsOf("Row") }],
});

let port: InspectorPort;
let stop: () => void;

beforeEach(async () => {
  document.body.innerHTML = "<ul><li>Milk</li></ul>";
  const host = createNodeHost(
    { page: createPage(), pageObjects: [FormPage] },
    selectors
  );
  stop = await host.start();
  await observePageObjects(host);
  port = inspectorPortOf(host);
});

afterEach(() => {
  stop();
  document.body.innerHTML = "";
});

/** The tool as the run card runs it, from what the runtime registered. */
async function runnableTool(name: string) {
  const { pageObjects, tools } = (await port.request(
    "getState",
    undefined
  )) as InspectorState;
  return listRunnableTools(pageObjects, tools).get(name)!;
}

/** The text the runtime refuses a call's input with, if it does. */
async function inputRefusal(name: string, input: unknown) {
  const { error } = (await port.request("runTool", {
    name,
    input,
  })) as InspectorCommandResult;
  return error?.match(/Input property .*/)?.[0];
}

const calls: [action: string, args: ToolArguments, refused: string[]][] = [
  ["save", { title: "Plan" }, []],
  ["save", { title: "Plan", email: "a@b.c", password: "secret" }, []],
  [
    "save",
    { title: "Plan", email: "a@b.c" },
    ["password is required when email is given"],
  ],
  [
    "save",
    { title: 1, note: "x" },
    ["title must be a string", "note is not supported"],
  ],
  ["tag", { others: ["x"] }, []],
  ["tag", { first: "a" }, ["more is required when first is given"]],
  ["tag", { first: "a", more: [] }, ["more must have at least 1 item"]],
];

describe.each([
  {
    className: "FormPage",
    where: "an action's own input",
    inputOf: (args: ToolArguments) => args,
    prefix: "",
  },
  {
    className: "Row",
    where: "a rooted action's args",
    inputOf: (args: ToolArguments) => ({ id: "po1", args }),
    prefix: "args.",
  },
])("the run card's word on $where", ({ className, inputOf, prefix }) => {
  it.each(calls)("is the runtime's: %s %j", async (action, args, refused) => {
    const name = `${className}.${action}`;
    const tool = await runnableTool(name);

    expect(
      argumentViolationsOf(tool)(args).map(
        ({ path, message }) => `${path} ${message}`
      )
    ).toEqual(refused);
    expect(await inputRefusal(name, inputOf(args))).toBe(
      refused.length
        ? refused.map((text) => `Input property ${prefix}${text}.`).join(" ")
        : undefined
    );
  });
});
