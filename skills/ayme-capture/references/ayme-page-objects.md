# Page Object Models

How to mark a Page Object Model, decorator by decorator, so ayme turns what a user does with it into Page Object Tools.

Put marked models in `.ts` files, with `experimentalDecorators` on, and keep them in `ayme/pom/`, as [The `ayme` folder](https://github.com/ayme-labs/ayme/blob/main/docs/guide/guides/ayme-folder.md) shows. A [Session](https://github.com/ayme-labs/ayme/blob/main/docs/guide/guides/connect-an-agent.md) of the `ayme` command builds them for Node. A marked model stays your Page Object Model: it needs no ayme base class, and it keeps working in your Playwright tests.

The [Inspector](https://github.com/ayme-labs/ayme/blob/main/docs/guide/guides/inspector.md) shows each model as its definition: the model with its description, its children, then its actions with theirs. An agent reads the Page Object Tree and the tool schemas instead. The examples below add up to this definition:

```text
ProjectsPage // Projects of the current workspace, visible to every member.
  newProjectButton
  newProjectDialog: NewProjectDialog
  filterChips[] // Filters applied to the list.
  projects: ProjectRow[]

  openNewProjectDialog(): NewProjectDialog
```

A bare member is a Locator, `[]` marks a collection, `: Model` a child Page Object, and `//` a description.

## `@ayme`

`@ayme` marks a class as a Page Object Model. A model's tools are listed only while it is on the page, and its options say when.

**`present`** says when a page is on the page: a function that gets the live Page Object as `self` and answers `true` or `false`.
Write it once, on a page base class that checks the URL, so every page is present on its route and its tools follow the user's navigation:

```ts
import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";

const onPage = (self: AppPage) =>
  new URL(self.page.url()).pathname === self.path;

@ayme({ present: onPage })
export abstract class AppPage {
  readonly page: Page;
  // Below a field: see Errors, "Playwright tests do not load".
  abstract readonly path: string;

  constructor(page: Page) {
    this.page = page;
  }
}

export class ProjectsPage extends AppPage {
  readonly path = "/projects";
}
```

Declare the function with a type, since TypeScript types an inline one's `self` as `unknown`. ayme asks it at any time: while it reads the page, and while a call waits for the Page Object its action returned. Keep it to reads, such as the URL, visibility or text.

`present` and all other Page Object Code, which is every predicate, child getter and method, and constructor ayme runs, run in Node in a Session. Browser-only globals such as `window` and `document` don't belong there, and neither does `URLPattern`, which Node lacks before 24: read the URL with `URL`, as above, and match it with a string or a RegExp. A throw there leaves its Page Object absent, and [Errors](https://github.com/ayme-labs/ayme/blob/main/docs/guide/reference/errors.md#a-page-object-has-no-tools) says where ayme reports it.

**`root`** returns the Locator of the element a component lives in, its Page Object Root. Write it once, on a component base class that takes that element:

```ts
const rootOf = (self: AppComponent) => self.root;

@ayme({ root: rootOf })
export abstract class AppComponent {
  readonly root: Locator;

  constructor(root: Locator) {
    this.root = root;
  }
}

export class NewProjectDialog extends AppComponent {
  get createButton() {
    return this.root.getByRole("button", { name: "Create" });
  }
}
```

The root decides two things:

- **Present:** while its root matches exactly one element on the page, the component's tools are listed.
- **Available:** while a click would reach the root, its tools can run on it. When something covers the root, such as an open dialog, the tools stay listed. A call on that component is refused with a reason that names what is in the way. A tool shared by several components, such as a row's, shows `available: false` only when none of them can run it.

Availability is measured at the root, so a component's root should contain everything its actions touch.

A model without `present` or `root` follows something else:

- A registered model is on the page while it is registered.
- A child is on the page while the model holding it is.

**`description`** says what the model stands for in the product, beyond what the page shows: whose data it holds, how far it reaches, such as one project or the whole workspace, and what it holds that outlives the page. A model whose name and page say enough needs none.

```ts
@ayme({
  description: "Projects of the current workspace, visible to every member.",
})
export class ProjectsPage extends AppPage {
  readonly path = "/projects";
}
```

## `@ayme.action`

`@ayme.action` marks a method as a Page Object Action, which becomes a tool named after its class and method, such as `ProjectsPage.openNewProjectDialog`.
Leave helper methods that only read the page unmarked, such as ones that return a heading's text or count rows; your tests can still call them.

An action can return a Page Object, as `openNewProjectDialog` returns a `NewProjectDialog`. An agent is told what it returns: that tool's description reads `Shows NewProjectDialog.` Returning a Page Object does not make its actions tools. Only a Page Object a model declares, as [`@ayme.child`](#aymechild) shows, has its actions listed.

The method's parameters are the tool's inputs. Plain data works: strings, numbers, booleans, unions of literals, arrays, tuples and plain objects. A function, a class instance such as `Date`, an object with methods, `any`, `unknown` or an open generic fails the build, which names the parameter.

Take two or more parameters as one destructured object, and keep a single parameter positional, as in `pick(name: string)`. A call then names each value, two values of the same type cannot be swapped, and an optional input is added without reordering every caller's arguments.

```ts
export class NewProjectDialog extends AppComponent {
  @ayme.action
  async fillProjectForm({ name, owner }: { name: string; owner: string }) {
    await this.root.getByLabel("Name").fill(name);
    await this.root.getByLabel("Owner").fill(owner);
    return this;
  }
}

// In a spec:
await dialog.fillProjectForm({ name: "Q3 launch", owner: "Ada" });
```

**`description`** tells an agent what its name and parameters cannot: what the action causes and who may do it. It states facts about the action and leaves the next step to the agent. An action whose description would only restate its name needs none.

```ts
export class ProjectRow extends AppComponent {
  @ayme.child
  get archiveButton() {
    return this.root.getByRole("button", { name: "Archive" });
  }

  @ayme.action({
    description:
      "Only the project's owner can archive it. Archived projects are restored from the Archived tab.",
  })
  async archive() {
    await this.archiveButton.click();
    return this;
  }
}
```

**`available`** declares when an action can run, for an action whose control shows only in some states or to some users.

Say a row shows its Remove button only to an admin of that project. The user is an admin of Launch plan but not of Q4 survey. `page_objects` lists each row with its class, `ProjectRow`, and its [Page Object id](https://github.com/ayme-labs/ayme/blob/main/docs/guide/reference/ayme.md#page-object-root):

```text
ProjectsPage
  newProjectButton: button "New project"
  filterChips: []
  projects:
    - ProjectRow po1
        removeButton: button "Remove"
    - ProjectRow po2
```

An agent names a row by its id. It calls `ProjectRow.remove({ id: "po2" })` to remove Q4 survey. The call is refused before anything runs:

```text
RuntimeStateError: ProjectRow "po2" is unavailable: Only admins can remove projects.
```

The reason comes from `available`. It is a function that gets the live Page Object and answers `true`, `false`, or a string that says why not. The string states why the action cannot run, and nothing about what to do next. It states only what the predicate checked: in this app a row shows Remove only to an admin of its project, so a row without the button is one the user is no admin of:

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

`ProjectRow.remove` stays listed, because it can run on Launch plan. For a member who is not an admin of any project, no row shows Remove. The tool then stays listed with `available: false` and `reason: "Only admins can remove projects"`. An agent reads that reason in `ayme tools`, or in the refusal when it calls the tool.

Like `present`, keep the predicate to reads.

**`destructive`** marks an action whose effect cannot be undone. Mark an action that deletes, sends, submits, pays or creates something in the real world, such as removing a project, placing an order or signing a contract. Leave unmarked an action the user can take back, such as opening a dialog, filling a form or archiving into a tab they can restore from.

```ts
export class ProjectRow extends AppComponent {
  @ayme.action({ available: canRemove, destructive: true })
  async remove() {
    await this.removeButton.click();
    return this;
  }
}
```

`ayme tools` prints `destructive` after the tool's name, so the agent or the harness driving it can stop before the call. ayme still runs the tool like any other. Write `true` in the decorator itself: the build reads it from source, as it reads `description`. [Destructive actions](https://github.com/ayme-labs/ayme/blob/main/docs/guide/reference/ayme.md#destructive-actions) has the details.

## `@ayme.child`

`@ayme.child` declares one part of a model: a Locator that matches one element, or one Page Object. Only declared parts appear in the model's definition.

Declare what an agent reads or acts on, such as the inputs, buttons and lists the model's actions are about. Leave undeclared what only your tests or helper code use, layout wrappers, and the root itself.

A child Page Object needs the declaration too. ayme reaches a component only through the members its models declare. Without `@ayme.collection` on `projects` below, no `ProjectRow` is reached, and `ProjectRow.remove` never becomes a tool. Nothing warns you. The [Inspector](https://github.com/ayme-labs/ayme/blob/main/docs/guide/guides/inspector.md)'s Model lens shows what a model holds.

Declare a locator as a getter, and a child page object built from `this.page` or `this.root` the same way. A getter reads `this.page` when the locator is used, after the constructor has set it.

```ts
export class ProjectsPage extends AppPage {
  readonly path = "/projects";

  @ayme.child
  get newProjectButton() {
    return this.page.getByRole("button", { name: "New project" });
  }

  get rows() {
    return this.page.getByRole("listitem"); // not declared: projects() reads it
  }

  @ayme.child
  get newProjectDialog() {
    return new NewProjectDialog(this.page.getByRole("dialog"));
  }

  @ayme.action
  async openNewProjectDialog(): Promise<NewProjectDialog> {
    await this.newProjectButton.click();
    await this.newProjectDialog.root.waitFor();
    return this.newProjectDialog;
  }
}
```

A Locator declared `@ayme.child` that matches several elements logs a [warning](https://github.com/ayme-labs/ayme/blob/main/docs/guide/reference/errors.md#a-page-object-has-no-tools), such as `ProjectsPage: its newProjectButton matches 2 elements.` An action on it then fails in Playwright's strict mode. Narrow the locator, or declare it `@ayme.collection`.

**`description`** says what the part is for, only when its name and the page do not.

## `@ayme.collection`

`@ayme.collection` declares many parts of one kind. It takes a Locator that matches any number of elements, or a method without parameters that returns Page Objects.

Return Page Objects from a method, not an array field. The method returns the rows the page shows now. An array field would keep the rows from when the model was built.

What to declare is as for [`@ayme.child`](#aymechild).

```ts
@ayme.collection({ description: "Filters applied to the list." })
get filterChips() {
  return this.page.getByTestId("filter-chip");
}

@ayme.collection
async projects(): Promise<ProjectRow[]> {
  return (await this.rows.all()).map((row) => new ProjectRow(row));
}
```

**`description`** works as for `@ayme.child`.

## Inheritance

A class that extends an `@ayme` class is a Page Object Model too, without a decorator of its own; its actions still need `@ayme.action`. It inherits `present`, `root` and `description`, each from the nearest base class that declares it, and every child its base classes declare.

The build finds the base class's `@ayme` in its source. When the base class comes from a declaration file, such as one in an installed package, the build cannot see the decorator: give the subclass its own `@ayme`. ayme still reads the `root` it inherits from the class as it runs.

A subclass that declares its own `present`, `root` or `description` overrides the inherited one and keeps the others. This drawer keeps `AppComponent`'s `root` and adds a `present`:

```ts
const isOpen = async (self: FiltersDrawer) =>
  (await self.root.getAttribute("data-state")) === "open";

@ayme({ present: isOpen })
export class FiltersDrawer extends AppComponent {}
```

`FiltersDrawer` is present only while both hold: its root matches one element on the page, and `isOpen` returns `true`.
