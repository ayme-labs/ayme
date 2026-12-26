# @ayme-dev/ayme

The decorators, `createAyme` and the runtime it returns over a Playwright `Page`, and the other exports of `@ayme-dev/ayme` and its entries.

## Entries

| Entry                       | For                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `@ayme-dev/ayme`            | Your Page Object Models and `ayme/page-objects.ts`: the decorators, the errors and the types. |
| `@ayme-dev/ayme/playwright` | Your Playwright tests: [`createAyme`](#createayme), a runtime over a Playwright `Page`.       |

Three more entries serve ayme itself: `@ayme-dev/ayme/internal`, `@ayme-dev/ayme/inspector` and `@ayme-dev/ayme/compiler`. Applications import none of them, and they may change in any release.

## Decorators

The decorators mark the parts of your Page Object Models that ayme turns into tools. [Page Object Models](../guides/ayme-page-objects.md) shows how to design models with them.

A subclass of a marked class is a Page Object Model too. It inherits the options, children and actions, and can override the options.

Write each `description` as a constant string, and `destructive` as `true` or `false`, in the decorator itself: the build reads them from the source.

### `@ayme`

`@ayme`, or `@ayme({ … })` with options, marks a class as a Page Object Model. ayme lists the model's actions as tools while the model is on the page.

```ts
@ayme({ present: onPage })
export abstract class AppPage { … }

@ayme({ description: "Projects of the current workspace, visible to every member." })
export class ProjectsPage extends AppPage { … }
```

| Option        | Type                                                         | What it is                                                                                     |
| ------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `description` | `string`                                                     | What the model stands for in the product. Agents read it with the model.                       |
| `present`     | `PresencePredicate`: `(self) => boolean \| Promise<boolean>` | Whether the Page Object is on the page now. See [Page Object presence](#page-object-presence). |
| `root`        | `RootPredicate`: `(self) => Locator \| Promise<Locator>`     | The element the Page Object lives in. See [Page Object root](#page-object-root).               |

### `@ayme.action`

`@ayme.action`, or `@ayme.action({ … })` with options, marks a method as a Page Object Action. ayme lists it as a Page Object Tool named after the class and the method, such as `ProjectRow.archive`, and the method's parameters are the tool's input.

```ts
@ayme.action({ description: "Only the project's owner can archive it." })
async archive() { … }
```

| Option        | Type                                                                                 | What it is                                                                                             |
| ------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `description` | `string`                                                                             | What the action causes and who may do it, for agents. See [Action descriptions](#action-descriptions). |
| `available`   | `AvailabilityPredicate`: `(self) => boolean \| string \| Promise<boolean \| string>` | Whether the action can run now, and if not, why. See [Action availability](#action-availability).      |
| `destructive` | `boolean`                                                                            | Marks an action that cannot be undone. See [Destructive actions](#destructive-actions).                |

### `@ayme.child` and `@ayme.collection`

`@ayme.child` marks one part of a model: a Locator that matches one element, or one Page Object. `@ayme.collection` marks many parts of one kind: a Locator that matches any number of elements, or a method without parameters that returns Page Objects.

```ts
@ayme.child
get searchbox() {
  return this.page.getByRole("searchbox");
}

@ayme.collection({ description: "Filters applied to the list." })
get filterChips() {
  return this.page.getByTestId("filter-chip");
}

@ayme.collection
async projects(): Promise<ProjectRow[]> {
  return (await this.rows.all()).map((row) => new ProjectRow(row));
}
```

Agents see only the parts you mark, and ayme reaches a child Page Object's tools only through them. Both decorators take one option, `description` (`AymeChildOptions`), which agents read after the part. A member that does not fit its decorator fails the build.

### Predicates

`present`, `root` and `available` are predicates: functions ayme calls with the live Page Object as `self`. ayme calls them often, each time it reads the page, and never as part of a tool call.

Keep them to reads that [answer at once](../guides/ayme-page-objects.md#ayme), such as `page.url()`, `isVisible()` or `count()`. A predicate that clicks, scrolls or focuses would change the page each time ayme reads it.

A `present` or `root` that throws leaves its Page Object absent, and an `available` that throws leaves its action unavailable. [Errors](errors.md#a-page-object-has-no-tools) shows where ayme reports it.

### Page Object presence

`present` answers whether the Page Object is on the page now. While it returns `true`, the model's tools are listed. While it returns `false`, they are withdrawn, and none of the model's parts are listed.

```ts
const onPage = async (self: AppPage) =>
  new URL(self.page.url()).pathname === self.path &&
  (await self.landmark.isVisible());

@ayme({ present: onPage })
export abstract class AppPage { … }
```

Every page that extends `AppPage` is then present while the URL's path is its `path` and its `landmark`, an element only the real page renders, is visible. The URL alone cannot tell the page from a no-access or error screen at the same URL: see [Page Object Models](../guides/ayme-page-objects.md#ayme).

| The model declares | It is present                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `present`          | While `present` returns `true`.                                                                                        |
| `root`             | While its root matches one element on the page.                                                                        |
| Both               | While both hold.                                                                                                       |
| Neither            | The whole time it is registered, as through `ayme/page-objects.ts`. As a child, while the model holding it is present. |

To keep a tool listed but refuse its calls with a reason, use [`available`](#action-availability) instead.

### Page Object root

`root` returns the Locator of the element the Page Object lives in: its Page Object Root. A page can show many instances of one component, such as one row per project, and the root tells them apart.

```ts
const rootOf = (self: AppComponent) => self.root;

@ayme({ root: rootOf })
export abstract class AppComponent { … }

export class ProjectRow extends AppComponent { … }
```

The root decides three things:

- **Presence:** the Page Object is on the page while its root matches one element.
- **Availability:** its tools can run while a click would reach the root. When something covers the root, such as an open dialog, a call is refused with a reason that names what is in the way.
- **Identity:** each instance gets a Page Object id, such as `po3`, which its tools take as `id`; see [Tool input](#tool-input). An instance keeps its id while its root stays on the page, and no other Page Object ever gets it.

#### Root-less models

A model with no `root` option, declared or inherited, is root-less, even when it has a field named `root`. A root-less model has no id, so ayme must reach it through exactly one marked member. Give a class a `root` when two pages both mark it, or when it is a collection item or a child below one. [Errors](errors.md#a-page-object-has-no-tools) shows the error you get otherwise.

Nothing that covers a root-less model makes its tools unavailable.

### Action availability

`available` answers whether an action can run now. It returns `true` when it can. When it cannot, it returns a string that says why, the Availability Reason, or `false` to give no reason.

```ts
@ayme.action({
  available: async (self: ProjectRow) =>
    (await self.removeButton.isVisible()) || "Only admins can remove projects",
})
async remove() { … }
```

ayme asks it for each instance on the page, and the tool stays listed either way:

- The tool is available while any instance passes. When none does, it is listed with `available: false` and the first failing instance's reason.
- A call on an instance that fails is refused before anything runs:

  ```text
  RuntimeStateError: ProjectRow "po2" is unavailable: Only admins can remove projects.
  ```

`available` guards the tool call only. An action that calls another action as a method runs it without asking that action's `available`, as a Playwright test that calls the method does.

Without `available`, an action can run while its Page Object can: its root is on the page and a click would reach it.

### Action descriptions

An agent reads a tool's description: the action's `description`, then the Page Objects the action returns.

```ts
@ayme.action({ description: "Opens the form for a new project." })
async openNewProjectDialog(): Promise<NewProjectDialog> { … }
```

| `description`                         | What agents read                                                 |
| ------------------------------------- | ---------------------------------------------------------------- |
| `"Opens the form for a new project."` | `Opens the form for a new project. Then shows NewProjectDialog.` |
| none                                  | `Shows NewProjectDialog.`                                        |

An action that may return one of several Page Objects names them all, joined by `or`. One that returns its own class, such as `ProjectRow.remove` returning `this`, names none. With no `description` and no other Page Object returned, the tool has no description. This text is the tool's `agentDescription` in [`ayme.tools.list()`](#toolinfo).

### Destructive actions

`destructive: true` marks an action whose effect cannot be undone, such as removing a project or placing an order.

```ts
@ayme.action({ destructive: true })
async remove() { … }
```

The mark only informs. ayme lists and runs the tool like any other, and whoever calls it decides what to do about the mark. It shows here:

| Where the tool is listed                      | What a marked tool carries                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------- |
| [`ayme.tools.list()`](#toolinfo)              | `destructive: true`                                                          |
| The [Inspector](../guides/inspector.md)       | A Destructive mark beside the tool's name on its page                        |
| [`ayme tools`](../guides/connect-an-agent.md) | `destructive` after the tool's name, and `"destructive": true` with `--json` |

A tool without the mark carries nothing in its place, so ayme never claims a tool is safe.

A `destructive` from a variable, a spread, options held in a variable or a computed key fails the build.

## createAyme

`createAyme(options)`, from `@ayme-dev/ayme/playwright`, creates a runtime over a Playwright `Page`, of type `PlaywrightAyme`, so your own code can list and run the tools. In a Playwright test:

```ts
import { createAyme } from "@ayme-dev/ayme/playwright";
import { ProjectsPage } from "#pom/ProjectsPage";

const ayme = createAyme({ page, pageObjects: [ProjectsPage] });
await ayme.start();
```

| Option        | Type                                                          | What it is                                                                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page`        | `Page`                                                        | The Playwright Page the runtime drives.                                                                                                                                                                                                   |
| `pageObjects` | `readonly PageObjectConstructor[]`                            | The Page Object classes to register for the runtime's lifetime, as [`ayme.pom.register`](#aymepom) does. Their type is `AymeOptions["pageObjects"]`, from `@ayme-dev/ayme`, which `ayme/page-objects.ts` satisfies.                       |
| `ignore`      | `ElementFilter`: a CSS selector, or `(page: Page) => Locator` | Elements to leave out of the page state, with their descendants, including ones that match later. A function runs once, on `start()`. The filter looks only in the page's own document, not in frames, and leaves the tool list as it is. |

Only `page` is required.

`await ayme.start()` starts the runtime and resolves with a function that stops it. A Page has one runtime at a time: a second `start()` on it throws a `RuntimeStateError` with `code: "active-owner"` until the first one stops. `start()` also registers the `ayme-ref` selector engine with Playwright, so a ref from a page state works in your own Playwright calls.

## ayme.tools

`ayme.tools` (`AymeTools`) lists the tools and runs them. A Page Object Tool is listed while its Page Object is on the page. An unavailable one stays listed, with `available: false`, and `run` refuses it with its reason.

| Member                      | What it does                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `run(name, input, { by }?)` | Runs a tool the way an agent's call runs it, as a Run for the Caller `by` names, `"app"` by default. A Page Object Tool resolves with [its answer](#a-page-object-tools-answer), and `page_objects` with its text. |
| `list()`                    | Every tool as [`ToolInfo`](#toolinfo), `page_objects` first, or `[]` while the runtime is stopped. It returns the same array until the list changes.                                                               |
| `subscribe(listener)`       | Calls `listener` with the new list each time it changes. Returns a function that unsubscribes.                                                                                                                     |

`run` checks a call in this order, and runs nothing until every check passes:

| Check                                                                          | Fails with                                                                                                  |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `by` is not empty, and the runtime is started.                                 | `RuntimeStateError`                                                                                         |
| A tool has the name.                                                           | `RuntimeStateError`: `There is no tool "<name>".`                                                           |
| The input matches the tool's input schema. Leaving `input` out counts as `{}`. | `ToolInputError`, naming every problem. See [Tool input](#tool-input) and [Errors](errors.md#a-call-fails). |
| A rooted tool's `id` names a Page Object of its class on the page.             | `RefResolutionError`                                                                                        |
| The tool, or the instance `id` names, is available.                            | `RuntimeStateError`, with the reason.                                                                       |

Errors from the Playwright Page pass through unchanged.

`by` names the Caller. The Inspector runs tools as `"inspector"`, and your code as `"app"` unless you pass another name, such as `{ by: "checkout-test" }`; use lowercase kebab-case. `callers` holds the built-in names.

Runs take turns, whatever their Caller: one at a time, in the order they start, each once the page has settled after the last. A child Run, one a tool starts from inside its action, runs within its parent's turn instead of waiting behind other Runs. A parent's child Runs still run one at a time.

### Tool input

Each action is one tool, however many instances the page shows. A rooted class's tool takes the instance's [Page Object id](#page-object-root) as `id`, and the action's arguments as `args`; leave out `args` when there are none. A [root-less](#root-less-models) class's tool takes the arguments directly.

Say rooted `ProjectRow` has `rename(name: string)`, and root-less `ProjectsPage` has `search(query: string)`:

```ts
await ayme.tools.run("ProjectRow.remove", { id: "po2" });
await ayme.tools.run("ProjectRow.rename", {
  id: "po1",
  args: { name: "Launch plan v2" },
});
await ayme.tools.run("ProjectsPage.search", { query: "web" });
```

An `id` not written `po<n>`, or a `ref` given in its place, fails with a `ToolInputError`.

### A Page Object Tool's answer

For a Page Object Tool, `run` resolves once its action has returned and the page has settled, with the answer an agent gets, a `PageObjectToolAnswer`. It waits for nothing else: when the action leads to a screen that appears later, wait for that screen yourself.

```ts
{
  settled: boolean;     // whether the page settled after the action; false while a new document loads
  result?: unknown;     // what the action returned, as JSON
  resultText?: string;  // what the action returned as text, in place of result, when it is not JSON
  url?: string;         // the page's URL, when the action changed it
  changes?: string;     // how the Page Objects on the page changed
}
```

`result` leaves out a field that is `undefined`, and has `null` for an `undefined` item of an array, as JSON does. An action that returns nothing has neither `result` nor `resultText`.

A value that holds something JSON has no form for, such as a `Date`, a `Map`, a Locator or `NaN`, is in `resultText` instead, as Node prints it: `{ paidAt: 1970-01-01T00:00:00.000Z }`. An object of Playwright's own, such as a `Page` or a `Response`, and an instance that holds one, as most Page Objects do, show as their class alone: `{ name: 'Ada', dialog: [InvoiceDialog] }`. An `APIResponse` shows its status without its headers, which can hold a session cookie: `APIResponse: 200 OK`. An error shows its message without its stack: `[Error: The name is taken.]`. A text over 4,000 characters is cut, and ends by saying so. A Page Object the action is declared to return has neither field: `changes` and `page_objects` show it.

`changes` is written as `page_objects` writes the page: a Page Object that went away is marked `(removed)`, one that appeared is shown in full after `+`, with its declared children and its id, a declared child whose value changed reads `old → new`, and a declared child whose content only changed order, such as a list or table that was sorted, reads `(reordered)` after its name, with its content below in the new order. When something else in the child changed too, only that is listed, not the new order. A focus that moved does not count as such a change: the child still reads `(reordered)`, and `[active]` in its content shows where the focus is now. It is absent when the Page Objects did not change.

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

When a new document starts loading while the action runs or while the page settles after it, `settled` is `false`, `url` is the URL being loaded when it differs from the page's, and `changes` is absent: list the Page Objects again to read the new page. The load need not be the action's own: one the page's code starts, such as after its router navigated, is answered the same way. For a form submit, `url` is the form's `action`. The call still lasts until its action returns, with no time limit, and the next call on the page waits for it.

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

| Field               | Value                                                                                                                                                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`              | The tool's name.                                                                                                                                                                                                                          |
| `authorDescription` | What the tool's author wrote. Absent when there is none.                                                                                                                                                                                  |
| `agentDescription`  | The text ayme gives agents. Hand this one to an agent of your own. On a Page Object Tool it adds the Page Objects the action returns; see [Action descriptions](#action-descriptions). On every other tool it equals `authorDescription`. |
| `inputSchema`       | The JSON Schema of the input; see [Tool input](#tool-input).                                                                                                                                                                              |
| `group`             | `"pageObject"` or `"agent"`.                                                                                                                                                                                                              |
| `available`         | Whether `run` can run it now. Only a Page Object Tool can be `false`: while its Page Object is unavailable, or while its [availability predicate](#action-availability) fails for every instance.                                         |
| `reason`            | Why the tool is unavailable, when there is a reason: what keeps a click from reaching the Page Object Root, or the string the availability predicate returned. [Errors](errors.md#unavailable-reasons) lists them.                        |
| `className`         | Page Object Tools only: the declaring class.                                                                                                                                                                                              |
| `returnPoms`        | Page Object Tools only: the other Page Objects the action may return. Absent when there are none.                                                                                                                                         |
| `destructive`       | `true` on a Page Object Tool marked destructive. Absent otherwise. See [Destructive actions](#destructive-actions).                                                                                                                       |

When no row shows a Remove button, the `ProjectRow.remove` entry from [Action availability](#action-availability) has `available: false, reason: "Only admins can remove projects"`.

## ayme.runs

`ayme.runs` (`AymeRuns`) is the log of the document's Runs: every call through `ayme.tools.run`, by any Caller, each followed by the child Runs it started.

| Member                | What it does                                                                                                                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list()`              | The newest 200 top-level Runs with their child Runs, oldest first, as `Run` objects. It returns the same array until a Run starts, gains an Interaction or ends. A new document starts an empty log. |
| `subscribe(listener)` | Calls `listener` with the new list each time it changes. Returns a function that unsubscribes.                                                                                                       |

A `Run` is one tool call. Say your code removes Launch plan with `await ayme.tools.run("ProjectRow.remove", { id: "po1" })`, an action that clicks the row's Remove button. The last entry of `ayme.runs.list()` is then:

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

| Field          | Value                                                                                                                                               |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Unique within the document.                                                                                                                         |
| `tool`         | The tool's name.                                                                                                                                    |
| `input`        | The input, as JSON. Absent for `undefined`.                                                                                                         |
| `by`           | Top-level Runs only: the Caller.                                                                                                                    |
| `parent`       | Child Runs only: the `id` of the Run that started it.                                                                                               |
| `status`       | `"running"`, `"succeeded"` or `"failed"`.                                                                                                           |
| `result`       | Succeeded Runs only: what its Caller received, as JSON, such as a Page Object Tool's [answer](#a-page-object-tools-answer). Absent for `undefined`. |
| `error`        | Failed Runs only: the error its Caller received, as its message after its name, unless the name is plain `Error`.                                   |
| `changes`      | Failed Runs only: how the Page Objects changed while it ran. Absent when they did not change.                                                       |
| `cause`        | Failed Runs only: the error the action failed with, when its Caller was told another one, such as that the page started loading.                    |
| `startedAt`    | Epoch milliseconds.                                                                                                                                 |
| `durationMs`   | Absent while the Run is running.                                                                                                                    |
| `interactions` | The Interactions the Run itself performed on the runtime's Page, in order.                                                                          |

An `Interaction` is one input the Run gave the page: a click, fill, key press, hover, selection or drag on an element, or a keyboard or mouse input.

| Field        | Value                                                                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `operation`  | The method, such as `"click"`, or `"keyboard.press"` for the keyboard.                                                                                                                      |
| `locator`    | The locator it acted on. Absent for the keyboard and the mouse.                                                                                                                             |
| `member`     | The Page Object member the locator came from, by its path as the call read it, such as `"ListPage.items[1].nameButton"`. Absent for a locator built inside the action, such as from `page`. |
| `elementKey` | For a `member` in a collection, the key of the element its locator matched as the call started, so the Inspector can highlight that element wherever it is now.                             |
| `value`      | The value it was given, such as a fill's text or a pressed key.                                                                                                                             |

Waits, assertions, focus changes, navigations and `scrollIntoViewIfNeeded` are not Interactions; a `mouse.wheel` call is. A child Run's Interactions are its own, not its parent's.

A failed Run is recorded too, and `run` still throws, even when the tool does not exist, is unavailable, or the runtime is stopped. Only an empty `by` throws without a Run, since there is no Caller to record.

## ayme.pom

`ayme.pom` (`AymePom`) holds one instance of each Page Object Model for the runtime.

| Member              | What it does                                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get(Model)`        | Returns the instance, created on first use.                                                                                                                                      |
| `register(Model)`   | Registers the class and returns its instance. Its tools are live while the runtime is started; a registration before `start()` takes effect on start. Registrations are counted. |
| `unregister(Model)` | Removes one registration. The tools are withdrawn when the last one goes.                                                                                                        |

Every registration of a class shares one instance, so a Page Object should keep no per-component state in its own fields.

### Classes with one name

ayme tells classes apart by name. Say `ProjectsPage` is registered, and its `accountMenu` is the `AccountMenu` in `projects/AccountMenu.ts`. When you register `SettingsPage`, whose `accountMenu` is a different `AccountMenu`, in `settings/AccountMenu.ts`, ayme leaves `SettingsPage` unregistered, and nothing throws: its tools are not listed, and the console gets a `RuntimeStateError` with `code: "same-named-class"`. Once `ProjectsPage` is unregistered, `SettingsPage` is registered without another call.

## Errors

ayme's own failures are `AymeError` subclasses: `ToolInputError`, `RefResolutionError` and `RuntimeStateError`. [Errors](errors.md) says what each means and lists the messages.
