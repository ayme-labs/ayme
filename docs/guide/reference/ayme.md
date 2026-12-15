# @ayme-dev/ayme

The decorators, `createAyme` and the runtime it returns over a Playwright `Page`, and the other exports of `@ayme-dev/ayme` and its entries.

## Entries

| Entry                       | For                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `@ayme-dev/ayme`            | Your Page Object Models and `ayme/page-objects.ts`: the decorators, the errors and the types. |
| `@ayme-dev/ayme/playwright` | Your Playwright tests: [`createAyme`](#createayme), a runtime over a Playwright `Page`.       |

Two more entries serve ayme itself: `@ayme-dev/ayme/internal` and `@ayme-dev/ayme/inspector`. Applications import none of them, and they may change in any release.

## Decorators

| Decorator                                                                 | Marks                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@ayme` or `@ayme({ description, root, present })`                        | A class as a Page Object Model. Its subclasses are Page Object Models too. A subclass inherits `description`, `root` and `present` and may declare its own. `root` is the model's root predicate and `present` its presence predicate; see below.                                                                                                                                       |
| `@ayme.action` or `@ayme.action({ description, available, destructive })` | A method as a Page Object Action, listed as a Page Object Tool. `available` is the action's availability predicate, [Action descriptions](#action-descriptions) says what agents read, and `destructive: true` marks an action that cannot be undone; see [Destructive actions](#destructive-actions). [Page Object Models](../guides/ayme-page-objects.md#aymeaction) covers the rest. |
| `@ayme.child` or `@ayme.child({ description })`                           | A field or getter as a Page Object Child: a Locator expected to match one element, or one Page Object.                                                                                                                                                                                                                                                                                  |
| `@ayme.collection` or `@ayme.collection({ description })`                 | A field or getter holding a Locator, or a method without parameters returning Page Objects, as a Child Collection.                                                                                                                                                                                                                                                                      |

[Page Object Models](../guides/ayme-page-objects.md) covers marking a model and its actions, tool names and inputs, Page Object Children and inheritance.

### Page Object Children

`@ayme.child` and `@ayme.collection` take the same options (`AymeChildOptions`): an optional `description`, a constant string that agents read after the member in its model's definition. Both type-check with TypeScript's legacy and standard decorators, as `@ayme.action` does. Only a declared member is a Page Object Child, and a declaration whose member does not fit fails the build. [Page Object Children](../guides/ayme-page-objects.md#aymechild) has the members each fits and what an undeclared member is.

### Page Object root and presence

`root` and `present` are predicates that get the live Page Object instance as `self`. Declared as their own functions, they type `self`.

A subclass inherits each from the nearest class in its chain that declares it, with or without a decorator of its own. It may declare its own. `root` and `present` are inherited separately, so a subclass can override one and keep the other.

They can run at any time, but never as part of a tool call. So they only read the page, as `isVisible()`, `count()` and `page.url()` do.

### Page Object presence

`present` is a presence predicate, `(self) => boolean | Promise<boolean>` (`PresencePredicate`). When it returns `true`, the Page Object is on the page and its tools are listed. When it returns `false`, its tools are withdrawn. To keep a tool listed but refused with a reason, use [`available`](#action-availability) instead.

A page base class that checks the URL makes every page that extends it present on its route:

```ts
const onPage = (self: AppPage) =>
  new URL(self.page.url()).pathname === self.path;

@ayme({ present: onPage })
export abstract class AppPage {
  readonly page: Page;
  // Below a field: see Troubleshooting, "Playwright tests do not load".
  abstract readonly path: string;

  constructor(page: Page) {
    this.page = page;
  }
}

export class ProjectsPage extends AppPage {
  readonly path = "/projects";
}
```

Without `present`, a model is present while its [root](#page-object-root) is on the page. With both, the root must be on the page and the predicate must return `true`. A root-less child with `present` is judged by its predicate alone. When a model's `present` returns `false`, none of its members are listed.

A predicate that reads the URL follows client-side routing and the browser's Back and Forward.

[Page Object Models](../guides/ayme-page-objects.md#ayme) says where `present` runs and which globals it can use.

A predicate that throws makes the Page Object absent. The console gets the error with the class, such as `ProjectsPage: its present predicate threw TypeError: store is undefined.`, once until the error changes. A Session's `ayme page-objects` and `ayme tools` list it right after the Tab line, and [Troubleshooting](../troubleshooting.md#a-page-object-has-no-tools) shows how.

Presence adds and withdraws tools. A present Page Object's availability is still measured at its root. [Connect an agent](../guides/connect-an-agent.md#set-up-your-project) says where a page such as `ProjectsPage` is listed.

#### Typed route parameters

Optional. A page base class can type its route parameters from its `path`, so that an action reads `self.params().id` with the name checked. A path with `:name` segments needs more than string equality, so `onPage` compares the path segment by segment; the type is the consumer's:

```ts
type RouteParams<Path extends string> =
  Path extends `${string}:${infer Name}/${infer Rest}`
    ? { [Key in Name | keyof RouteParams<Rest>]: string }
    : Path extends `${string}:${infer Name}`
      ? { [Key in Name]: string }
      : Record<never, string>;

// The params of a path with `:name` segments, or undefined when the URL is elsewhere.
const matchPath = (path: string, page: Page) => {
  const want = path.split("/");
  const have = new URL(page.url()).pathname.split("/");
  if (want.length !== have.length) return undefined;
  const params: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    const segment = have[i] ?? "";
    if (!part.startsWith(":")) {
      if (part !== segment) return undefined;
    } else if (segment === "") return undefined;
    else params[part.slice(1)] = segment;
  }
  return params;
};
const onPage = (self: AppPage) => matchPath(self.path, self.page) !== undefined;

@ayme({ present: onPage })
export abstract class AppPage<Path extends string = string> {
  readonly page: Page;
  // Below a field: see Troubleshooting, "Playwright tests do not load".
  abstract readonly path: Path;

  constructor(page: Page) {
    this.page = page;
  }

  params(): RouteParams<Path> | undefined {
    return matchPath(this.path, this.page) as RouteParams<Path> | undefined;
  }
}

export class ProjectPage extends AppPage<"/projects/:id"> {
  readonly path = "/projects/:id";
}
```

An app with a typed router calls the router's matcher from the predicate instead, with the same `self`.

### Page Object root

`root` is a root predicate, `(self) => Locator | Promise<Locator>` (`RootPredicate`). The Locator it answers names the Page Object Root.

- The Page Object is present while the Locator resolves to one rendered element.
- The Page Object gets a Page Object id, written `po<n>`, such as `po3`, and every tool of the class takes it as `id`. The runtime numbers its Page Objects in the order it first shows them, keeps an id while the root's element stays on the page, and never gives it to another Page Object. An `id` not written `po<n>` is refused with a `ToolInputError`, and one whose Page Object is no longer on the page fails with a `RefResolutionError`.
- Availability is measured at that element.

Each action is listed once per class, however many instances the page shows. Take a component base class, `AppComponent`, whose `root` is the element a component is built on. `ProjectRow` extends it, and `ProjectsPage` holds one `ProjectRow` per list item. A locator is a getter.

```ts
const rootOf = (self: AppComponent) => self.root;

@ayme({ root: rootOf })
export abstract class AppComponent {
  readonly root: Locator;

  constructor(root: Locator) {
    this.root = root;
  }
}

export class ProjectRow extends AppComponent {
  @ayme.child
  get removeButton() {
    return this.root.getByRole("button", { name: "Remove" });
  }

  @ayme.action
  async remove() {
    await this.removeButton.click();
    return this;
  }

  @ayme.action
  async rename(name: string) {
    // ...
  }
}

export class ProjectsPage extends AppPage {
  readonly path = "/projects";
  get rows() {
    return this.page.getByRole("listitem");
  }

  @ayme.child
  get searchbox() {
    return this.page.getByRole("searchbox");
  }

  @ayme.collection
  async projects(): Promise<ProjectRow[]> {
    return (await this.rows.all()).map((row) => new ProjectRow(row));
  }

  @ayme.action
  async search(query: string) {
    await this.searchbox.fill(query);
  }
}
```

`page_objects` lists each row with its class and its Page Object id:

```text
ProjectsPage
  searchbox: searchbox
  projects:
    - ProjectRow po1
        removeButton: button "Remove"
    - ProjectRow po2
        removeButton: button "Remove"
```

There is one `ProjectRow.remove` tool for both rows. A Session's agent calls it with `ayme call`. A Playwright test calls it through the runtime that [`createAyme`](#createayme) returns over the test's `page`:

```ts
import { createAyme } from "@ayme-dev/ayme/playwright";
import { ProjectsPage } from "#pom/ProjectsPage";

const ayme = createAyme({ page, pageObjects: [ProjectsPage] });
await ayme.start();
```

A rooted class's tool takes two inputs. `id` is the instance's Page Object id, a `PageObjectId`. `args` holds the action's arguments:

```ts
await ayme.tools.run("ProjectRow.remove", { id: "po2" }); // removes Q4 survey
await ayme.tools.run("ProjectRow.rename", {
  id: "po1",
  args: { name: "Launch plan v2" },
});
```

Leave out `args` when the action takes no input. A rooted page or single child is called the same way as a collection item.

An `id` that is not a `ProjectRow` on the page is refused before anything runs:

```text
RefResolutionError: Cannot call ProjectRow.remove on Page Object "po3": it is not a ProjectRow on the page.
```

An `id` that is not written `po<n>` is refused with a `ToolInputError`, as is a call that gives `ref`.

`ProjectsPage` declares no `root`, because `AppPage` gives it only `present`. A root-less class's tool takes the action's arguments directly, with no `id`:

```ts
await ayme.tools.run("ProjectsPage.search", { query: "web" });
```

Two instances of one class whose roots are the same element count as one instance, with one id.

`AppComponent` declares the predicate as its own function to type `self`. A Locator declared `@ayme.child` that resolves to the root's element is the root, not a child. The model lists it once.

A root predicate that throws makes the Page Object absent. The console gets the error with the instance's path, such as `ProjectRow at ProjectsPage.projects[0]: its root predicate threw TypeError: frame is undefined.`

#### Root-less models

Only the `root` option anchors a model. A model whose class chain declares no `root` option is root-less, even when it has a member named `root`. To anchor it, give the option to the model or to its base class.

A root-less model's tools are never unavailable because something covers it. Its presence depends on where it sits:

| Root-less model                               | Present while                                     |
| --------------------------------------------- | ------------------------------------------------- |
| Registered, without `present`                 | It is registered.                                 |
| A single Page Object Child, without `present` | The Page Object it is reached through is present. |
| Either of the above, with `present`           | The presence predicate returns `true`.            |

A root-less class has no `id`, so it must be reached from exactly one declared member. A class two pages both declare needs a root. So does a collection item, and every Page Object Child below it. [Troubleshooting](../troubleshooting.md#a-page-object-has-no-tools) shows the error you get otherwise.

### Action availability

`available` is an availability predicate, `(self) => boolean | string | Promise<boolean | string>` (`AvailabilityPredicate`), where `self` is the live Page Object instance. `true` means the action can run now. A string means it cannot, and the string is its Availability Reason. `false` means it cannot, with no reason.

The predicate runs during the runtime's observation of the page, the same read-only probe that checks Page Object Roots. It never runs when the action is called. It must not scroll, click, focus or change the page.

It runs once for each present instance. It is skipped for an instance whose root a click would not reach, because that instance is already unavailable.

Give `remove` on `ProjectRow` from [Page Object root](#page-object-root) a predicate. A row shows its Remove button only to an admin of that project:

```ts
export class ProjectRow extends AppComponent {
  @ayme.child
  get removeButton() {
    return this.root.getByRole("button", { name: "Remove" });
  }

  @ayme.action({
    available: async (self: ProjectRow) =>
      (await self.removeButton.isVisible()) ||
      "Only admins can remove projects",
  })
  async remove() {
    await this.removeButton.click();
    return this;
  }
}
```

An inline predicate names the type of `self`, as `(self: ProjectRow)` does here; without it, `self` is `unknown`. When several actions share one predicate, declare it as its own function and pass it to each:

```ts
const isEditable = async (self: ProjectEditor) =>
  (await self.archivedBadge.isHidden()) || "This project is archived";

export class ProjectEditor extends AppComponent {
  @ayme.action({ available: isEditable })
  async save() {
    // …
  }

  @ayme.action({ available: isEditable })
  async rename(name: string) {
    // …
  }
}
```

The user is an admin of Launch plan but not of Q4 survey, so only Launch plan's row has a Remove button:

```text
- e5 list:
  - e6 ProjectRow po1:
    - text: Launch plan
    - e7 button "Archive"
    - e8 button "Rename"
    - e9 button "Remove"
  - e10 ProjectRow po2:
    - text: Q4 survey
    - e11 button "Archive"
    - e12 button "Rename"
```

- `ayme.tools.list()` lists `ProjectRow.remove` with `available: true`, because Launch plan passes.
- `ayme.tools.run("ProjectRow.remove", { id: "po1" })` removes Launch plan.
- `ayme.tools.run("ProjectRow.remove", { id: "po2" })` is refused before anything runs, with Q4 survey's reason: `RuntimeStateError: ProjectRow "po2" is unavailable: Only admins can remove projects.`
- If no row passed, the tool would be listed with `available: false` and the first failing row's reason.

A predicate that throws makes the action unavailable. Its reason is the sentence the console gets, such as `Panel.remove: its available predicate threw TypeError: store is undefined.`. A call is refused with it, leaving out the tool's own name at the start: `Panel.remove is unavailable: its available predicate threw TypeError: store is undefined.` [Troubleshooting](../troubleshooting.md#a-page-object-has-no-tools) says where else ayme reports it. Without `available`, an action is available while its Page Object is: its root is present and a click would reach it.

Availability never adds or withdraws a tool. [`ayme.tools`](#aymetools) says how an unavailable tool is listed and refused.

### Action descriptions

An agent reads an action's description, then the Page Objects the action returns. Say `ProjectsPage` has an action that opens a `NewProjectDialog`:

```ts
export class NewProjectDialog extends AppComponent {
  get createButton() {
    return this.root.getByRole("button", { name: "Create" });
  }
}

export class ProjectsPage extends AppPage {
  readonly path = "/projects";

  @ayme.child
  get newProjectButton() {
    return this.page.getByRole("button", { name: "New project" });
  }

  @ayme.child
  get newProjectDialog() {
    return new NewProjectDialog(this.page.getByRole("dialog"));
  }

  @ayme.action({ description: "Opens the form for a new project." })
  async openNewProjectDialog(): Promise<NewProjectDialog> {
    await this.newProjectButton.click();
    return this.newProjectDialog;
  }
}
```

| `description` given                   | What agents get                                                  |
| ------------------------------------- | ---------------------------------------------------------------- |
| `"Opens the form for a new project."` | `Opens the form for a new project. Then shows NewProjectDialog.` |
| none                                  | `Shows NewProjectDialog.`                                        |

An action that may return one of several Page Objects names them all, joined by `or`. An action that returns its own class, as `ProjectRow.remove` does, names none. This text is the tool's `agentDescription` in [`ayme.tools.list()`](#toolinfo).

An action that has no description and returns no other Page Object has no description at all.

### Destructive actions

`destructive: true` marks an action whose effect cannot be undone, such as deleting a record or submitting an order:

```ts
export class ProjectRow extends AppComponent {
  @ayme.action({ destructive: true })
  async remove() {
    await this.removeButton.click();
  }
}
```

The mark only informs. ayme still lists and runs the tool like any other: it never asks for confirmation, refuses a call or hides the tool. What to do about the mark is up to whoever calls the tool.

| Where the tool is listed                      | What a marked tool carries                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------- |
| [`ayme.tools.list()`](#toolinfo)              | `destructive: true`                                                          |
| The [Inspector](../guides/inspector.md)       | A Destructive mark beside the tool's name on its page                        |
| [`ayme tools`](../guides/connect-an-agent.md) | `destructive` after the tool's name, and `"destructive": true` with `--json` |

A tool without the mark carries nothing in its place, so ayme never says a tool is safe.

The build reads `destructive` from source, as it reads `description`, so it must be written as `true` or `false`. `false` is the same as leaving it out. A value from a variable, a spread, options held in a variable, or a computed key the build cannot resolve fails the build. A subclass inherits the mark with the action.

## createAyme

`createAyme(options)`, from `@ayme-dev/ayme/playwright`, creates a runtime over a Playwright `Page`, of type `PlaywrightAyme`.

| Option        | Type                                                          | Meaning                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page`        | `Page`                                                        | The Playwright Page the runtime drives.                                                                                                                                                                                                                                                                                                                                                                               |
| `ignore`      | `ElementFilter`: a CSS selector, or `(page: Page) => Locator` | Drops matching elements and their descendants from the page state. A function gets `page` and returns a Locator. An element that matches later is dropped too. A function runs once, on `start()`; one that throws or returns no Locator fails `start()` with a `ToolInputError`. A filter matches only the page's own document, never inside a frame, and changes the page state only: the tool list stays the same. |
| `pageObjects` | `PageObjectConstructor[]`                                     | Page Object classes registered for the runtime's lifetime, one [`pom.register`](#aymepom) each when the runtime is created. `AymeOptions["pageObjects"]`, from `@ayme-dev/ayme`, is their type, which `ayme/page-objects.ts` satisfies.                                                                                                                                                                               |

`ignore` takes effect on `start()` and is cleared when the runtime stops.

`await ayme.start()` makes the runtime the owner of its Page and resolves with the function that stops it. A Page has one owner at a time: a start while the Page already has one throws a `RuntimeStateError` with `code: "active-owner"`; once that owner stops, a runtime can start again. It registers the `ayme-ref` selector engine on Playwright's `selectors`, once per process, so a ref a page state prints resolves in your own Playwright calls.

## ayme.tools

`ayme.tools` (`AymeTools`) reaches every tool by its name.

Presence decides whether a Page Object Tool is listed. It is listed while any instance of its class is on the page. Availability decides whether a listed tool would run. An unavailable tool stays listed with `available: false`. Each consumer treats it like this:

| Consumer     | An unavailable tool is                        |
| ------------ | --------------------------------------------- |
| `ayme.tools` | Listed. `run` refuses a call with its reason. |
| Inspector    | Shown dimmed, with its reason.                |

| Member                      | Behavior                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run(name, input, { by }?)` | Runs the tool as a Run for the Caller `by` names, `"app"` by default, the way an agent's call runs it. `page_objects` resolves with its text. A Page Object Tool resolves with [its answer](#a-page-object-tools-answer), the one an agent gets, typed `PageObjectToolAnswer` for a name of the form `Class.member`. A name typed only as `string` resolves as `string | PageObjectToolAnswer`. |
| `list()`                    | Every tool, `page_objects` first, as [`ToolInfo`](#toolinfo) objects. Returns the same array until the list changes, and `[]` while the runtime is not started.                                                                                                                                                                                                        |
| `subscribe(listener)`       | Calls `listener` with the new list after it changes: the runtime starts or stops, a class is registered for the first time or unregistered for the last, a Page Object appears on the page or leaves it, or a tool becomes available or unavailable or its reason changes. Returns the function that unsubscribes.                                                     |

`run` checks a call in this order. Nothing runs until every check passes. Child Runs are checked the same way.

| Check                                                                          | Fails with                                                                |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `by` is not empty, and the runtime is started.                                 | `RuntimeStateError`                                                       |
| A tool has the name.                                                           | `RuntimeStateError`: `There is no tool "<name>".`                         |
| The input matches the tool's input schema. Leaving `input` out counts as `{}`. | `ToolInputError`, naming every problem. See [Errors](errors.md#messages). |
| A rooted tool's `id` names a Page Object of its class on the page.             | `RefResolutionError`                                                      |
| The tool, or the instance `id` names, is available.                            | `RuntimeStateError`, with the reason.                                     |

Errors from the Playwright Page pass through unchanged.

Every Caller starts its Runs through `run`: the Inspector as `"inspector"`, and your code as `"app"` unless it passes another name, such as `{ by: "checkout-test" }`. A Caller name is any non-empty string; use lowercase kebab-case, which is not enforced. `callers` holds the built-in names (`callers.app`, `callers.webmcp`, `callers.inspector`); `BuiltInCaller` is one of them, and `Caller` is any name.

Runs take turns: the page runs one at a time, in the order they were started, whatever their Callers. After an action, the next Run starts once the page has settled. A failed Run ends its turn like any other.

A child Run runs inside its parent's turn, so it doesn't wait behind other Runs. A parent's child Runs run one after the other, in the order it starts them. So two started together never act on the page at once.

### A Page Object Tool's answer

A Page Object Tool's `run` answers once its action has returned and the page has settled after it, with the answer an agent gets, typed `PageObjectToolAnswer`. ayme adds no other wait: an action returns when its own work is done, and the screen it leads to is the caller's to wait for.

```ts
{
  settled: boolean;   // whether the page settled after the action; false while a new document loads
  result?: unknown;   // what the action returned, when that is a JSON value
  url?: string;       // the page's URL, when the action changed it
  changes?: string;   // how the Page Objects on the page changed
}
```

`changes` is in the notation of `page_objects`: a Page Object that went away is marked `(removed)`, one that appeared is shown in full after `+`, with its declared children and its id, and a declared child whose value changed reads `old → new`. It is absent when the Page Objects did not change.

```ts
{
  settled: true,
  result: 2,
  changes: `ShoppingListPage
  items:
    + Item po4
        name: text: Eggs`,
}
```

Inside a declared element, only what changed shows, under the element it belongs to. Here selecting a row also checked the checkbox inside it:

```text
Item po2
  row: row "Milk" → row "Milk" [selected]
    - checkbox "Pick" → checkbox "Pick" [checked]
```

When the action starts loading a new document, `settled` is `false`, `url` is the URL it loads when that differs from the page's, and `changes` is absent: list the Page Objects again to read the new page. For a form submit, `url` is the form's `action`. Such a call lasts until its action returns, however long after the load that is, with no time limit, and the next call on the page waits until it ends.

### ToolInfo

`ayme.tools.list()` has this entry for `ProjectsPage.openNewProjectDialog` from [Action descriptions](#action-descriptions):

```ts
{
  name: "ProjectsPage.openNewProjectDialog",
  authorDescription: "Opens the form for a new project.",
  agentDescription: "Opens the form for a new project. Then shows NewProjectDialog.",
  inputSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
  group: "pageObject",
  available: true,
  className: "ProjectsPage",
  returnPoms: ["NewProjectDialog"],
}
```

| Field               | Value                                                                                                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`              | The tool's name.                                                                                                                                                                                                                                               |
| `authorDescription` | What the tool's author wrote. Absent when there is none.                                                                                                                                                                                                       |
| `agentDescription`  | The text ayme's own adapters give agents. Hand this one to an agent of your own. On a Page Object Tool it adds the Page Objects the page shows afterwards; see [Action descriptions](#action-descriptions). On every other tool it equals `authorDescription`. |
| `inputSchema`       | The JSON Schema of the input. A rooted class's tools take `id` and `args`; see [Page Object root](#page-object-root).                                                                                                                                          |
| `group`             | `"pageObject"` or `"agent"`.                                                                                                                                                                                                                                   |
| `available`         | Whether `run` can run it now. Only a Page Object Tool can be `false`. That happens while its Page Object is unavailable, or while its [availability predicate](#action-availability) fails for every instance.                                                 |
| `reason`            | The Availability Reason, when the tool is unavailable and has one. See [Availability Reasons](#availability-reasons).                                                                                                                                          |
| `className`         | Page Object Tools only: the declaring class.                                                                                                                                                                                                                   |
| `returnPoms`        | Page Object Tools only: the other Page Objects the action may return. Absent when there are none.                                                                                                                                                              |
| `destructive`       | `true` on a Page Object Tool marked destructive. Absent otherwise. See [Destructive actions](#destructive-actions).                                                                                                                                            |

When no row shows a Remove button, the `ProjectRow.remove` entry from [Action availability](#action-availability) has `available: false, reason: "Only admins can remove projects"`.

### Availability Reasons

A `reason` comes from one of two places.

**The runtime** writes one when the Page Object Root is on the page but a click would not reach it. Say the New project dialog is open and covers the list from [Action availability](#action-availability). The dialog covers both rows. So `ayme.tools.list()` has `{ name: "ProjectRow.remove", available: false, reason: 'a click would not reach it; dialog "New project" is in the way', … }`. A call on Launch plan is refused with `ProjectRow "po1" is unavailable: a click would not reach it; dialog "New project" is in the way.`

The reason names what the click would hit instead, by its role and accessible name, as a Playwright snapshot of the page shows them:

| What blocks the root   | The reason names                                                             |
| ---------------------- | ---------------------------------------------------------------------------- |
| An element covering it | The covering element, or its nearest ancestor with a role: here, the dialog. |
| An open native modal   | The modal.                                                                   |
| An `inert` ancestor    | That ancestor.                                                               |

An element with no accessible name is named by its role alone, such as `dialog`. A role of `generic`, `none` or `presentation` names nothing, and neither does an element hidden from the accessibility tree. When nothing in the way can be named, such as a plain `div` overlay or `pointer-events: none` on `body`, the reason is just `a click would not reach it`. The role is the element's own: the runtime never infers a kind of widget, such as a modal or popover, from what it measured.

**Your predicate** produces every other reason: the string the action's [availability predicate](#action-availability) returned. One that threw gives the sentence of the Page Object Code that threw, as [Action availability](#action-availability) shows.

## ayme.runs

`ayme.runs` (`AymeRuns`) is the document's Run log: the Runs started through `ayme.tools.run`, by any Caller, each listed once its turn starts, and the child Runs a tool starts, each listed after the Run that started it.

| Member                | Behavior                                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list()`              | The newest 200 top-level Runs with their child Runs, oldest first, as `Run` objects; an older top-level Run is dropped with its children. Returns the same array until a Run starts, gains an Interaction, or ends. A new document starts an empty log. |
| `subscribe(listener)` | Calls `listener` with the new list when a Run starts, gains an Interaction, or ends. Returns the function that unsubscribes.                                                                                                                            |

A `Run` is one tool call in the log. Say your code removes Launch plan from [Action availability](#action-availability) with `await ayme.tools.run("ProjectRow.remove", { id: "po1" })`. The action clicks the row's Remove button. The last entry of `ayme.runs.list()` is then:

```ts
{
  id: "1",
  tool: "ProjectRow.remove",
  input: { id: "po1" },
  by: "app",
  status: "succeeded",
  result: {
    settled: true,
    changes: "ProjectsPage\n  projects:\n    - ProjectRow po1 (removed)",
  },
  startedAt: 1794147726312,
  durationMs: 388,
  interactions: [{ operation: "click", locator: "…" }],
}
```

| Field          | Value                                                                                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Unique within the document.                                                                                                                                            |
| `tool`         | The tool's name.                                                                                                                                                       |
| `input`        | The input, as JSON. Absent for `undefined`.                                                                                                                            |
| `by`           | Top-level Runs only: the Caller.                                                                                                                                       |
| `parent`       | Child Runs only: the `id` of the Run that started it. A child Run has no `by`.                                                                                         |
| `status`       | `"running"`, `"succeeded"` or `"failed"`.                                                                                                                              |
| `result`       | Succeeded Runs only: what its Caller received, as JSON captured when it returned: a Page Object Tool's [answer](#a-page-object-tools-answer). Absent for `undefined`.  |
| `error`        | Failed Runs only: the error its Caller received: its message, prefixed with its name unless that is plain `Error`.                                                     |
| `changes`      | Failed Runs only: how the Page Object Tree changed while it ran, as the error its Caller received carries it. Absent when it did not change.                           |
| `cause`        | Failed Runs only, when its Caller was told another error than the one its action failed with, such as that the page started loading: the error its action failed with. |
| `startedAt`    | Epoch milliseconds.                                                                                                                                                    |
| `durationMs`   | Absent while the Run is running.                                                                                                                                       |
| `interactions` | The Interactions the Run performed itself on the runtime's Page, in order.                                                                                             |

An `Interaction` is one input the Run gave the page. It is an input on an element, such as a click, fill, key press, hover, selection or drag, or a keyboard or mouse input.

| Field        | Value                                                                                                                                                                                                                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `operation`  | The method, such as `"click"`, or `"keyboard.press"` for the keyboard.                                                                                                                                                                                                                                                        |
| `locator`    | The locator it acted on. Absent for the keyboard and the mouse.                                                                                                                                                                                                                                                               |
| `member`     | The Page Object member that locator came from, by its path from the registered Page Object as the member was read for the call, such as `"ListPage.items[1].nameButton"`. An element of a collection keeps the place it had then. Absent for a locator no member handed out, such as one built from `page` inside the action. |
| `elementKey` | For a `member` read from a collection, the key of the one element its locator matched as the call started: the element it acted on, wherever it is now. The key names that element in the document of the call, for the Inspector's highlight.                                                                                |
| `value`      | The value it was given, such as a fill's text or a pressed key.                                                                                                                                                                                                                                                               |

Waits, assertions, focus changes, navigations and `scrollIntoViewIfNeeded` are not Interactions. A `mouse.wheel` call is one, as a mouse input. A child Run's Interactions are its own, not its parent's.

A failed Run is still recorded, and `run` still throws. This includes a call whose tool does not exist or is unavailable, and one made while the runtime is not started. Only an empty `by` throws without recording a Run, because there is no Caller to record.

## ayme.pom

`ayme.pom` (`AymePom`) holds one Page Object of each Page Object Model for the runtime.

| Member              | Behavior                                                                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get(Model)`        | Returns the instance, created on first use.                                                                                                                                                                             |
| `register(Model)`   | Counts a registration and returns the instance. The class's tools are live while the runtime is started. Registrations made before `start()` take effect on start. See [Classes with one name](#classes-with-one-name). |
| `unregister(Model)` | Removes one registration. The tools are withdrawn when the last one is removed.                                                                                                                                         |

Every registration of a class shares one instance, so a Page Object should keep no per-component state in its own fields.

### Classes with one name

ayme tells classes apart by name. Say `ProjectsPage` is registered, and its `accountMenu` child is the `AccountMenu` in `projects/AccountMenu.ts`. Now you register `SettingsPage`, whose `accountMenu` is a different `AccountMenu`, in `settings/AccountMenu.ts`. `SettingsPage` is not registered, and nothing throws. The console gets a `RuntimeStateError` with `code: "same-named-class"`, and `SettingsPage`'s tools are not listed. Once `ProjectsPage` is unregistered, `SettingsPage` is registered without another call.

## Errors

ayme's own failures are `AymeError` subclasses: `ToolInputError`, `RefResolutionError` and `RuntimeStateError`. [Errors](errors.md) says what each means and lists the messages.
