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

[Page Object Models](../guides/ayme-page-objects.md) shows how to use each, with examples.

### Page Object Children

`@ayme.child` and `@ayme.collection` take the same options (`AymeChildOptions`): an optional `description`, a constant string that agents read after the member in its model's definition. Both type-check with TypeScript's legacy and standard decorators, as `@ayme.action` does. Only a declared member is a Page Object Child, and a declaration whose member does not fit fails the build. A Locator declared `@ayme.child` that resolves to the root's element is the root, not a child, and the model lists it once. [Page Object Children](../guides/ayme-page-objects.md#aymechild) has the members each fits and what an undeclared member is.

### Predicates

`root`, `present` and `available` are predicates: functions that get the live Page Object instance as `self`. ayme runs them whenever it reads the page, never as part of a tool call. So they only read the page, as `isVisible()`, `count()` and `page.url()` do, and never scroll, click, focus or change it.

A subclass inherits `root` and `present` separately, each from the nearest class in its chain that declares it, with or without a decorator of its own. So it can override one and keep the other.

A `root` or `present` that throws makes its Page Object absent, and an `available` that throws makes its action unavailable. [Errors](errors.md#a-page-object-has-no-tools) says where ayme reports it.

### Page Object presence

`present` is a presence predicate, `(self) => boolean | Promise<boolean>` (`PresencePredicate`). While it returns `true`, the Page Object is on the page and its tools are listed. While it returns `false`, its tools are withdrawn and none of its members are listed. To keep a tool listed but refuse its calls with a reason, use [`available`](#action-availability) instead.

Without `present`, a model is present while its [root](#page-object-root) is on the page. With both, the root must be on the page and the predicate must return `true`. [Root-less models](#root-less-models) says when a model with neither is present.

A predicate that reads the URL follows client-side routing and the browser's Back and Forward. [Page Object Models](../guides/ayme-page-objects.md#ayme) shows one on a page base class, and says which globals it can use.

### Page Object root

`root` is a root predicate, `(self) => Locator | Promise<Locator>` (`RootPredicate`). The Locator it answers names the Page Object Root.

- The Page Object is present while the Locator resolves to one rendered element.
- Availability is measured at that element: while a click would not reach it, the Page Object's tools are unavailable.
- The Page Object gets a Page Object id, written `po<n>`, such as `po3`, which every tool of its class takes as `id`; see [Tool input](#tool-input). The runtime numbers its Page Objects in the order it first shows them, keeps an id while the root's element stays on the page, and never gives it to another Page Object. Two instances of one class whose roots are the same element count as one, with one id.

#### Root-less models

Only the `root` option anchors a model. A model whose class chain declares no `root` option is root-less, even when it has a member named `root`. To anchor it, give the option to the model or to its base class.

| Root-less model                               | Present while                                     |
| --------------------------------------------- | ------------------------------------------------- |
| Registered, without `present`                 | It is registered.                                 |
| A single Page Object Child, without `present` | The Page Object it is reached through is present. |
| Either of the above, with `present`           | The presence predicate returns `true`.            |

Nothing that covers a root-less model makes its tools unavailable.

A root-less class has no id, so it must be reached from exactly one declared member. A class two pages both declare needs a root. So does a collection item, and every Page Object Child below it. [Errors](errors.md#a-page-object-has-no-tools) shows the error you get otherwise.

### Action availability

`available` is an availability predicate, `(self) => boolean | string | Promise<boolean | string>` (`AvailabilityPredicate`). `true` means the action can run now. A string means it cannot, and the string is its Availability Reason. `false` means it cannot, with no reason.

It runs once for each present instance. It is skipped for an instance whose root a click would not reach, because that instance is already unavailable. Without `available`, an action is available while its Page Object is: its root is present and a click would reach it.

Availability never adds or withdraws a tool. A tool is available while any instance passes. Otherwise it stays listed with `available: false` and the first failing instance's reason. A call on an instance that fails is refused before anything runs, with that instance's reason. [Page Object Models](../guides/ayme-page-objects.md#aymeaction) shows a predicate and the refusal.

### Action descriptions

An agent reads an action's description, then the Page Objects the action returns. For `ProjectsPage.openNewProjectDialog` from [Page Object Models](../guides/ayme-page-objects.md#aymechild), which returns a `NewProjectDialog`:

| `description` given                   | What agents get                                                  |
| ------------------------------------- | ---------------------------------------------------------------- |
| `"Opens the form for a new project."` | `Opens the form for a new project. Then shows NewProjectDialog.` |
| none                                  | `Shows NewProjectDialog.`                                        |

An action that may return one of several Page Objects names them all, joined by `or`. An action that returns its own class, as `ProjectRow.remove` does, names none. An action that has no description and returns no other Page Object has no description at all. This text is the tool's `agentDescription` in [`ayme.tools.list()`](#toolinfo).

### Destructive actions

`destructive: true` marks an action whose effect cannot be undone. [Page Object Models](../guides/ayme-page-objects.md#aymeaction) says which actions to mark.

The mark only informs. ayme still lists and runs the tool like any other: it never asks for confirmation, refuses a call or hides the tool. What to do about the mark is up to whoever calls the tool.

| Where the tool is listed                      | What a marked tool carries                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------- |
| [`ayme.tools.list()`](#toolinfo)              | `destructive: true`                                                          |
| The [Inspector](../guides/inspector.md)       | A Destructive mark beside the tool's name on its page                        |
| [`ayme tools`](../guides/connect-an-agent.md) | `destructive` after the tool's name, and `"destructive": true` with `--json` |

A tool without the mark carries nothing in its place, so ayme never says a tool is safe.

The build reads `destructive` from source, as it reads `description`, so it must be written as `true` or `false`. `false` is the same as leaving it out. A value from a variable, a spread, options held in a variable, or a computed key the build cannot resolve fails the build. A subclass inherits the mark with the action.

## createAyme

`createAyme(options)`, from `@ayme-dev/ayme/playwright`, creates a runtime over a Playwright `Page`, of type `PlaywrightAyme`. In a Playwright test:

```ts
import { createAyme } from "@ayme-dev/ayme/playwright";
import { ProjectsPage } from "#pom/ProjectsPage";

const ayme = createAyme({ page, pageObjects: [ProjectsPage] });
await ayme.start();
```

| Option        | Type                                                          | Meaning                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page`        | `Page`                                                        | The Playwright Page the runtime drives.                                                                                                                                                                                                                                                                                                                                                                               |
| `ignore`      | `ElementFilter`: a CSS selector, or `(page: Page) => Locator` | Drops matching elements and their descendants from the page state. A function gets `page` and returns a Locator. An element that matches later is dropped too. A function runs once, on `start()`; one that throws or returns no Locator fails `start()` with a `ToolInputError`. A filter matches only the page's own document, never inside a frame, and changes the page state only: the tool list stays the same. |
| `pageObjects` | `PageObjectConstructor[]`                                     | Page Object classes registered for the runtime's lifetime, one [`pom.register`](#aymepom) each when the runtime is created. `AymeOptions["pageObjects"]`, from `@ayme-dev/ayme`, is their type, which `ayme/page-objects.ts` satisfies.                                                                                                                                                                               |

`ignore` takes effect on `start()` and is cleared when the runtime stops.

`await ayme.start()` makes the runtime the owner of its Page and resolves with the function that stops it. A Page has one owner at a time: a start while the Page already has one throws a `RuntimeStateError` with `code: "active-owner"`; once that owner stops, a runtime can start again. It registers the `ayme-ref` selector engine on Playwright's `selectors`, once per process, so a ref a page state prints resolves in your own Playwright calls.

## ayme.tools

`ayme.tools` (`AymeTools`) reaches every tool by its name.

Presence decides whether a Page Object Tool is listed: it is listed while any instance of its class is on the page. Availability decides whether a listed tool would run. An unavailable tool stays listed with `available: false`, and `run` refuses a call with its reason.

| Member                      | Behavior                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run(name, input, { by }?)` | Runs the tool as a Run for the Caller `by` names, `"app"` by default, the way an agent's call runs it. `page_objects` resolves with its text. A Page Object Tool resolves with [its answer](#a-page-object-tools-answer), the one an agent gets, typed `PageObjectToolAnswer` for a name of the form `Class.member`. A name typed only as `string` resolves as `string | PageObjectToolAnswer`. |
| `list()`                    | Every tool, `page_objects` first, as [`ToolInfo`](#toolinfo) objects. Returns the same array until the list changes, and `[]` while the runtime is not started.                                                                                                                                                                                                        |
| `subscribe(listener)`       | Calls `listener` with the new list after it changes: the runtime starts or stops, a class is registered for the first time or unregistered for the last, a Page Object appears on the page or leaves it, or a tool becomes available or unavailable or its reason changes. Returns the function that unsubscribes.                                                     |

`run` checks a call in this order. Nothing runs until every check passes. Child Runs are checked the same way.

| Check                                                                          | Fails with                                                                                                  |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `by` is not empty, and the runtime is started.                                 | `RuntimeStateError`                                                                                         |
| A tool has the name.                                                           | `RuntimeStateError`: `There is no tool "<name>".`                                                           |
| The input matches the tool's input schema. Leaving `input` out counts as `{}`. | `ToolInputError`, naming every problem. See [Tool input](#tool-input) and [Errors](errors.md#a-call-fails). |
| A rooted tool's `id` names a Page Object of its class on the page.             | `RefResolutionError`                                                                                        |
| The tool, or the instance `id` names, is available.                            | `RuntimeStateError`, with the reason.                                                                       |

Errors from the Playwright Page pass through unchanged.

Every Caller starts its Runs through `run`: the Inspector as `"inspector"`, and your code as `"app"` unless it passes another name, such as `{ by: "checkout-test" }`. A Caller name is any non-empty string; use lowercase kebab-case, which is not enforced. `callers` holds the built-in names (`callers.app`, `callers.webmcp`, `callers.inspector`); `BuiltInCaller` is one of them, and `Caller` is any name.

Runs take turns: the page runs one at a time, in the order they were started, whatever their Callers. After an action, the next Run starts once the page has settled. A failed Run ends its turn like any other.

A child Run runs inside its parent's turn, so it doesn't wait behind other Runs. A parent's child Runs run one after the other, in the order it starts them. So two started together never act on the page at once.

### Tool input

Each action is one tool per class, however many instances the page shows. A rooted class's tool takes two inputs: `id`, the instance's [Page Object id](#page-object-root), a `PageObjectId`, and `args`, the action's arguments. Leave out `args` when the action takes none. A [root-less](#root-less-models) class's tool takes the action's arguments directly, with no `id`.

Say rooted `ProjectRow` has `rename(name: string)`, and root-less `ProjectsPage` has `search(query: string)`:

```ts
await ayme.tools.run("ProjectRow.remove", { id: "po2" });
await ayme.tools.run("ProjectRow.rename", {
  id: "po1",
  args: { name: "Launch plan v2" },
});
await ayme.tools.run("ProjectsPage.search", { query: "web" });
```

An `id` not written `po<n>`, or a `ref` given in its place, fails the input check with a `ToolInputError`.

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

| Field               | Value                                                                                                                                                                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`              | The tool's name.                                                                                                                                                                                                                                                             |
| `authorDescription` | What the tool's author wrote. Absent when there is none.                                                                                                                                                                                                                     |
| `agentDescription`  | The text ayme's own adapters give agents. Hand this one to an agent of your own. On a Page Object Tool it adds the Page Objects the page shows afterwards; see [Action descriptions](#action-descriptions). On every other tool it equals `authorDescription`.               |
| `inputSchema`       | The JSON Schema of the input. A rooted class's tools take `id` and `args`; see [Tool input](#tool-input).                                                                                                                                                                    |
| `group`             | `"pageObject"` or `"agent"`.                                                                                                                                                                                                                                                 |
| `available`         | Whether `run` can run it now. Only a Page Object Tool can be `false`. That happens while its Page Object is unavailable, or while its [availability predicate](#action-availability) fails for every instance.                                                               |
| `reason`            | The Availability Reason, when the tool is unavailable and has one: the runtime's, when a click would not reach the Page Object Root, or the string the action's [availability predicate](#action-availability) returned. [Errors](errors.md#unavailable-reasons) lists them. |
| `className`         | Page Object Tools only: the declaring class.                                                                                                                                                                                                                                 |
| `returnPoms`        | Page Object Tools only: the other Page Objects the action may return. Absent when there are none.                                                                                                                                                                            |
| `destructive`       | `true` on a Page Object Tool marked destructive. Absent otherwise. See [Destructive actions](#destructive-actions).                                                                                                                                                          |

When no row shows a Remove button, the `ProjectRow.remove` entry from [Page Object Models](../guides/ayme-page-objects.md#aymeaction) has `available: false, reason: "Only admins can remove projects"`.

## ayme.runs

`ayme.runs` (`AymeRuns`) is the document's Run log: the Runs started through `ayme.tools.run`, by any Caller, each listed once its turn starts, and the child Runs a tool starts, each listed after the Run that started it.

| Member                | Behavior                                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list()`              | The newest 200 top-level Runs with their child Runs, oldest first, as `Run` objects; an older top-level Run is dropped with its children. Returns the same array until a Run starts, gains an Interaction, or ends. A new document starts an empty log. |
| `subscribe(listener)` | Calls `listener` with the new list when a Run starts, gains an Interaction, or ends. Returns the function that unsubscribes.                                                                                                                            |

A `Run` is one tool call in the log. Say your code removes Launch plan with `await ayme.tools.run("ProjectRow.remove", { id: "po1" })`, an action that clicks the row's Remove button. The last entry of `ayme.runs.list()` is then:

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
