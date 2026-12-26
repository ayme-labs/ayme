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
Write it once, on a page base class that checks the URL and a landmark, one element only the real page renders. Every page is then present on its route, and its tools follow the user's navigation:

```ts
import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";

const onPage = async (self: AppPage) =>
  new URL(self.page.url()).pathname === self.path &&
  (await self.landmark.isVisible());

@ayme({ present: onPage })
export abstract class AppPage {
  readonly page: Page;
  // Below a field: see Errors, "Playwright tests do not load".
  abstract readonly path: string;
  // One element only this page renders, by a test id or CSS that matches it alone.
  abstract get landmark(): Locator;

  constructor(page: Page) {
    this.page = page;
  }
}

export class ProjectsPage extends AppPage {
  readonly path = "/projects";

  get landmark() {
    return this.page.getByTestId("projects-heading");
  }
}
```

The landmark tells the page from another screen the app shows at the same URL, such as "You have no access to this workspace" or an error screen. If `present` checked the URL alone, the page's tools would stay listed there, and a call would wait for controls that screen does not have.

Pick an element the page shows in all its states, such as its main heading, and locate it by a test id or by CSS that matches it alone: with two matches `isVisible()` throws, and the page is absent. A role locator such as `getByRole("heading")` stops matching while an open dialog sets `aria-hidden` on the rest of the page, as Radix and reka-ui dialogs do, and the page would then be absent together with the dialog it holds.

Declare the function with a type, since TypeScript types an inline one's `self` as `unknown`. ayme asks it whenever it reads the page, so keep it to reads, such as the URL, visibility or text.

Ask only with reads that answer at once, such as `isVisible()`, `count()` or `allInnerTexts()`. One that waits for a missing element, such as `isEnabled()`, `getAttribute()` or `textContent()`, makes each ask wait out Playwright's `actionTimeout`, 5 seconds in a Session unless your config sets it, and one `ayme` command asks several times.

A path with `:name` segments, such as `/projects/:id`, never equals the URL's path. Compare it segment by segment instead, or call your router's matcher:

```ts
const isAtPath = (self: AppPage) => {
  const want = self.path.split("/");
  const have = new URL(self.page.url()).pathname.split("/");
  return (
    want.length === have.length &&
    want.every((part, i) =>
      part.startsWith(":") ? have[i] !== "" : part === have[i]
    )
  );
};

const onPage = async (self: AppPage) =>
  isAtPath(self) && (await self.landmark.isVisible());
```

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
- **Available:** while a click would reach the root, its tools can run on it. When something covers the root, such as an open dialog, the tools stay listed. A call on that component is refused with a reason that names what is in the way.

Availability is measured at the root, so a component's root should contain everything its actions touch.

A model without `present` or `root` follows something else:

- A model listed in `ayme/page-objects.ts` is on the page the whole time.
- A child is on the page while the model holding it is.

**`description`** says what the model stands for in the product, beyond what the page shows: whose data it holds, how far it reaches, such as one project or the whole workspace, and what it holds that outlives the page. A model whose name and page say enough needs none.

```ts
@ayme({
  description: "Projects of the current workspace, visible to every member.",
})
export class ProjectsPage extends AppPage {
  // path and landmark, as above
}
```

## `@ayme.action`

`@ayme.action` marks a method as a Page Object Action, which becomes a tool named after its class and method, such as `ProjectsPage.openNewProjectDialog`.
Leave helper methods that only read the page unmarked, such as ones that return a heading's text or count rows; your tests can still call them.

An action can return a Page Object, as `openNewProjectDialog` returns a `NewProjectDialog`, and the tool's description then names it. Returning a Page Object does not make its actions tools. Only a Page Object a model declares, as [`@ayme.child`](#aymechild) shows, has its actions listed. The returned Page Object is not in the answer's `result` either: a declared one that appeared shows in the answer's `changes`, with its id when it has a root.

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

An object parameter with a default, such as `{ name, owner }: ProjectForm = blankForm`, is all or nothing: an agent may leave it out, but a call that gives `name` alone is refused with `Input property args.owner is required when name is given.`, or `owner` in place of `args.owner` for a page's action.

Say in JSDoc what a parameter's name and type cannot, such as its unit or its format. The text becomes the parameter's description in the tool's input schema, which an agent reads in `ayme tools`. Write it as `@param` for a parameter with a name, and as a comment above the property in its type for a destructured one:

```ts
type Invitation = {
  /** Where the invitation goes; it need not be a member yet. */
  email: string;
  role: "viewer" | "editor";
};

export class InviteDialog extends AppComponent {
  @ayme.action
  async send({ email, role }: Invitation) {
    await this.root.getByLabel("Email").fill(email);
    await this.root.getByLabel("Role").selectOption(role);
    return this;
  }

  /** @param days How long the invitation stays valid, in days. */
  @ayme.action
  async expireAfter(days: number) {
    await this.root.getByLabel("Expires after").fill(String(days));
    return this;
  }
}
```

Start a property's comment on a new line: TypeScript ignores one that follows other code on its line, as in `{ /** … */ email: string }`. These reach no agent either: a property's comment tagged `@internal`, a `@param` for a destructured parameter as a whole, and a comment on an array pattern's element.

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

`archive()` is a single click, and an action because it carries something for the agent: its description. Mark a single click as an action when it has a `description`, an `available` or a `destructive` to carry, or when it takes the user to another Page Object, as `openNewProjectDialog` does. Otherwise declare its Locator as [`@ayme.child`](#aymechild): the agent sees it in the Page Object Tree and clicks it with its own browser automation.

**`available`** declares when an action can run, for an action whose control shows only in some states or to some users. It is a function that gets the live Page Object and answers `true`, `false`, or a string that says why not. Say a row shows its Remove button only to an admin of that project:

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

The user is an admin of Launch plan but not of Q4 survey. A call of `ProjectRow.remove` on Q4 survey's row is refused before anything runs:

```text
RuntimeStateError: ProjectRow "po2" is unavailable: Only admins can remove projects.
```

`ProjectRow.remove` stays listed, because it can run on Launch plan. When no row can run it, the tool stays listed as unavailable, with that reason, which an agent reads in `ayme tools`.

The string states why the action cannot run, not what to do next, and only what the predicate checked: in this app a row shows Remove only to an admin of its project, so a row without the button is one the user is no admin of. Like `present`, keep the predicate to reads that answer at once.

`available` guards the tool call only. An action that calls another action as a method, such as `await row.remove()`, runs it without that check, as your Playwright tests do. When the outer action needs the same condition, give it its own `available`, which gets the Page Object but not the call's arguments.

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

The build reads `@ayme.child` and `@ayme.collection` only in a Page Object Model and the classes it extends: in a helper class with no `@ayme` in its chain, which a model holds but does not extend, it ignores them, and a model that declares that helper as its child fails the build with `Page Object Child SearchPage.searchBox holds neither a Locator nor a Page Object (SearchBox).`

Declare a locator as a getter, and a child page object built from `this.page` or `this.root` the same way. A getter reads `this.page` when the locator is used, after the constructor has set it.

```ts
export class ProjectsPage extends AppPage {
  // path and landmark, as above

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

TypeScript checks the names of the decorators' options, and the build does not: a misspelt key such as `descripton` is dropped without a word unless a type check, such as `tsc --noEmit`, runs.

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
  (await self.root
    .and(self.root.page().locator('[data-state="open"]'))
    .count()) > 0;

@ayme({ present: isOpen })
export class FiltersDrawer extends AppComponent {}
```

`FiltersDrawer` is present only while both hold: its root matches one element on the page, and `isOpen` returns `true`.
