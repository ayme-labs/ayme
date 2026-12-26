# Page object design

The examples follow one flow: on a projects page, the user opens a dialog,
picks an owner in a combobox and creates a project.

## Find the boundaries

A page object stands for a boundary: a part of the UI the user's next
interaction happens in. A page is the outermost boundary. Inside it, look for:

- An element that appears and disappears as the user works, such as a menu, a
  dialog, a drawer or a picker.
- A repeated structure, such as rows or cards. Each repeated item is a boundary
  of its own, and the controls inside an item belong to the item, never to the
  page or the list.

A boundary becomes a page component when it owns an action or holds parts to
read, such as a project row with its name and owner. Revealing a button or expanding
explanatory text stays within the current boundary.

## Write base classes for pages and components

A page takes Playwright's `Page`. A component takes the `Locator` of its
root, and its members are scoped to that root. Write each base
once, so every page and component extends one.

```ts
export abstract class AppPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }
}

export abstract class AppComponent {
  readonly root: Locator;

  constructor(root: Locator) {
    this.root = root;
  }
}
```

## Define locators as getters

Define every locator as a getter. Define a child page object the same way when
building it from `this.page` or `this.root`.

A getter runs when the locator is read, after `page` or `root` is assigned:

```ts
class LoginPage {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  get submit() {
    return this.page.getByRole("button", { name: "Submit" });
  }
}
```

The constructor assigns `page` or `root`. A getter is the only place a locator
is defined.

## Root a component at what its actions touch

A component's root contains every element its actions touch, and its members'
locators are scoped to that root.

Follow what the user sees as one part, not necessarily where it renders. A
combobox's dropdown belongs to the combobox, even when the app renders the
dropdown elsewhere in the page. Give that part its own component, rooted where
it renders, and make it a child of the component it belongs to:

```ts
export class Combobox extends AppComponent {
  get input() {
    return this.root.getByRole("combobox");
  }
  // Rendered at the end of the document, so located from the page.
  get options() {
    return new ComboboxOptions(this.root.page().getByRole("listbox"));
  }

  async select(option: string) {
    await this.input.click();
    await this.options.choose(option);
    return this;
  }
}

export class ComboboxOptions extends AppComponent {
  async choose(option: string) {
    await this.root.getByRole("option", { name: option, exact: true }).click();
    return this;
  }
}
```

The flow's page objects, which the sections below add actions to:

```ts
export class ProjectsPage extends AppPage {
  get newProjectButton() {
    return this.page.getByRole("button", { name: "New project" });
  }
  // Rendered at the end of the document, so located from the page.
  get newProjectDialog() {
    return new NewProjectDialog(this.page.getByRole("dialog"));
  }
}

export class NewProjectDialog extends AppComponent {
  get nameInput() {
    return this.root.getByLabel("Name");
  }
  get nameError() {
    return this.root.getByTestId("name-error");
  }
  // The owner picker, the Combobox from above.
  get owner() {
    return new Combobox(this.root.getByTestId("owner"));
  }
  get createButton() {
    return this.root.getByRole("button", { name: "Create" });
  }
}

// The page a created project opens on.
export class ProjectPage extends AppPage {
  // Not getByRole("heading", { level: 1 }): the Projects page's heading
  // matches that too, and it stays on the page behind the dialog.
  get heading() {
    return this.page.getByTestId("project-heading");
  }
}
```

## Return repeated components from a method

A repeated item becomes a component when it has actions or parts to read, as
any other boundary does. A list of plain items stays one locator that matches
all of them. Return the components from a method without parameters, one per
element. Each call then returns the items the page shows at that moment:

```ts
// On ProjectsPage:
get rows() {
  return this.page.getByRole("listitem");
}

async projects(): Promise<ProjectRow[]> {
  return (await this.rows.all()).map((row) => new ProjectRow(row));
}

// ✅ A component: each row has parts to read and an action of its own.
export class ProjectRow extends AppComponent {
  get name() {
    return this.root.getByTestId("project-name");
  }
  get owner() {
    return this.root.getByTestId("project-owner");
  }
  get archiveButton() {
    return this.root.getByRole("button", { name: "Archive" });
  }

  // ❌ Not components: each tag is plain text, with nothing to read inside it
  // and nothing to do.
  get tags() {
    return this.root.getByTestId("project-tag");
  }

  async archive() {
    await this.archiveButton.click();
    return this;
  }
}
```

## Place each action on the boundary of its trigger

An action belongs to the closest boundary around the element that triggers it.
When that boundary is not a component yet, make it one rather than lifting the
action higher.

A dialog has no `open()` of its own, since the button that opens it lives
outside the dialog. The page owns that button, so the page owns the action,
and holds the dialog as its child:

```ts
// On ProjectsPage:
get newProjectDialog() {
  return new NewProjectDialog(this.page.getByRole("dialog"));
}

async openNewProjectDialog() {
  await this.newProjectButton.click();
  await this.newProjectDialog.root.waitFor();
  return this.newProjectDialog;
}
```

## What makes an action

A method is an action when it moves the user to another boundary, or groups
the interactions of one goal, such as filling a form's fields. A single click
or fill is not worth promoting to an action: the control stays a named
locator.

```ts
// On ProjectsPage:
// ✅ An action: it moves the user to another boundary.
async openNewProjectDialog() {
  await this.newProjectButton.click();
  await this.newProjectDialog.root.waitFor();
  return this.newProjectDialog;
}

// On NewProjectDialog:
// ✅ An action: one goal, several interactions.
// Two or more inputs come as one object; a single input stays positional.
async fillProjectForm({ name, owner }: { name: string; owner: string }) {
  await this.nameInput.fill(name);
  await this.owner.select(owner);
  return this;
}

// ❌ Not an action: `nameInput` is already a locator a caller can fill.
async fillNameInput(name: string) {
  await this.nameInput.fill(name);
}
```

## Locator Strategy

Prefer, in order: a test id; a role or label locator; CSS or XPath when
neither fits. Visible text changes with copy and locale, so match with
`getByText` only when nothing else tells members apart. Replace a locator that
is likely to break or match the wrong element:

- Text that spans several elements, such as a container's whole text run
  together.
- A position, `nth()` or `first()`, among generic elements.
- A locator that matches an ancestor of the element rather than the element.

```ts
// On ProjectRow, locating the project's name:
// ❌ The row's whole text, run together across its cells.
this.root.page().getByText("Website redesign Abel Archive");
// ❌ A position among generic elements.
this.root.locator("div").nth(2);
// ❌ The row around the name, not the name.
this.root.page().locator("tr", { hasText: "Website redesign" });
// ✅
this.root.getByTestId("project-name");
```

Role locators skip content hidden with `aria-hidden`. Radix and reka-ui modal
menus, selects and dialogs set `aria-hidden` on the rest of the page while
they are open, so a Page Object Root found by role behind one stops matching:
its Page Objects leave the Page Object Tree instead of turning unavailable.
Root those Page Objects at a test id or CSS.

```ts
// On InboxPage, the message list behind a reka-ui menu:
// ❌ Matches nothing while the menu is open.
this.page.getByRole("list", { name: "Messages" });
// ✅ Still matches, so the list's actions turn unavailable.
this.page.getByTestId("messages");
```

Radix and reka-ui name a menu after the button that opens it, such as
"Sort: Newest first", not after a label of its own. Root a menu at a test id.
An open submenu is a second menu, so `getByRole("menu")` matches both while
one is open, and a root that matches several elements leaves the Page Object
out; use `getByRole("menu")` only for a menu that opens no submenu.

```ts
// On SortControl, the menu its button opens:
// ❌ The menu is named after its button, so this matches nothing.
this.root.page().getByRole("menu", { name: "Sort messages" });
// ✅
this.root.page().getByTestId("sort-menu");
```

## Compute derived state in a query method

Tests check state through the locators directly, with Playwright's web-first
assertions. Add a method only when a test needs one value that several
locators decide together, or a value parsed or normalized from one, and name
it after that value. A method that wraps one locator call, such as
`isBadgeVisible()`, adds nothing.

```ts
export class ProjectEditor extends AppComponent {
  get errorBanner() {
    return this.root.getByRole("alert");
  }
  get spinner() {
    return this.root.getByRole("progressbar");
  }
  get savedBadge() {
    return this.root.getByText("Saved");
  }
  get taskCount() {
    return this.root.getByTestId("task-count"); // "12 tasks"
  }

  // Several locators decide one value.
  async saveState() {
    const [error, saving, saved] = await Promise.all([
      this.errorBanner.isVisible(),
      this.spinner.isVisible(),
      this.savedBadge.isVisible(),
    ]);
    if (error) return "error";
    if (saving) return "saving";
    if (saved) return "saved";
    return "idle";
  }

  // A value parsed from one locator.
  async tasks() {
    return Number.parseInt(await this.taskCount.innerText(), 10);
  }
}
```

A test checks them with `expect.poll`, which retries as web-first assertions
do: `await expect.poll(() => editor.saveState()).toBe("saved")`.

## Name actions between interaction and intent

Name an action above the raw interaction and below the business goal: a UI
verb, with a business noun when it helps. `openNewProjectDialog()` and
`fillProjectForm()` say what happens; `clickPlus()` restates the interaction,
and `launchProject()` hides which UI it drives.

## Use generic components for generic UI

A control with no business meaning, such as a combobox, a menu or a modal, is
a generic component: named after the control, free of the app's terms, and
reused across pages. It knows nothing about the app's flow, so its actions
return only what is its own, such as itself. The page or component that uses
it knows where the flow continues:

```ts
export class Modal extends AppComponent {
  get closeButton() {
    return this.root.getByRole("button", { name: "Close" });
  }

  async close() {
    await this.closeButton.click();
    await this.root.waitFor({ state: "hidden" });
    return this;
  }
}

// On NewProjectDialog: it holds a generic Modal and adds the app's meaning.
// It knows the projects page is behind it.
get modal() {
  return new Modal(this.root);
}

async cancel() {
  await this.modal.close();
  return new ProjectsPage(this.root.page());
}
```

## Know only yourself and your children

A page object uses its own members and its children: the components it holds
as members. The page or component an action leads to is named only as the
action's return value; its locators and its actions belong to whoever
continues there.

```ts
// On NewProjectDialog:
// ❌ Reaches into the page that follows.
async create() {
  await this.createButton.click();
  const projectPage = new ProjectPage(this.root.page());
  await projectPage.heading.waitFor();
  await projectPage.dismissWelcomeTip();
  return projectPage;
}

// ✅ Uses only the dialog's own button, waits for the dialog to close, and
// names where the user continues.
async create() {
  await this.createButton.click();
  await this.root.waitFor({ state: "hidden" });
  return new ProjectPage(this.root.page());
}
```

## Wait only for the action's own outcome

An action returns once its own outcome shows on its own root and children:
its dialog closed, its error message appeared, its button stopped spinning.
`openSettings()` clicks only when its panel isn't already open, and returns
once the panel is. An action that leaves the page returns once its own part
of the page is gone, or after its last interaction when nothing of its own
shows that; waiting for the next page belongs to whoever drives the browser,
such as a test's next assertion.

```ts
// On SignInPage:
// ❌ Waits for the page that follows.
async logIn(email: string, password: string) {
  await this.fillCredentials(email, password);
  await this.logInButton.click();
  await this.page.waitForURL("/projects");
  return new ProjectsPage(this.page);
}

// ✅ Waits for whichever of its own outcomes shows: its form goes away, or its
// error appears. With neither, both waits time out and the action fails.
async logIn(email: string, password: string): Promise<ProjectsPage | this> {
  await this.fillCredentials(email, password);
  await this.logInButton.click();
  const left = await Promise.any([
    this.form.waitFor({ state: "hidden" }).then(() => true),
    this.errorMessage.waitFor().then(() => false),
  ]);
  return left ? new ProjectsPage(this.page) : this;
}
```

## Navigate to full URLs in ayme Page Objects

A Session started with `ayme open` resolves a relative URL against the
Playwright Test config's `baseURL` when the config's Playwright projects agree
on it, but one started with `ayme attach` cannot, and no Session runs an
action with the config's fixtures or login. So `page.goto("/projects")` works
in a test, and fails in a Session on an attached browser or when those projects
disagree. In an ayme Page Object, an action that navigates goes to a full URL,
such as `new URL("/projects", this.page.url())`, so that it works in a test and
in every Session, and a login the action needs is set up with your browser
automation before the call.

## Return where the user continues

An action promises the boundary the user's next interaction happens in, and
promises only what always holds:

- When it always leads to the same place, return that page or component.
- When it has one of several outcomes, such as a created project or a
  validation error, wait for whichever of its own outcomes appears and return
  the matching page or component. The return type is their union, and a test
  asserts which one it got.
- Otherwise, such as when it closes back to whichever page opened it, return
  `this`, and let the caller continue.

When none of its own outcomes appears, let the action fail rather than
returning one of them anyway.

```ts
// On NewProjectDialog:
async create(): Promise<ProjectPage | this> {
  await this.createButton.click();
  // The dialog's own outcomes: it closed, or it shows its error. With
  // neither, both waits time out and the action fails.
  const closed = await Promise.any([
    this.root.waitFor({ state: "hidden" }).then(() => true),
    this.nameError.waitFor().then(() => false),
  ]);
  return closed ? new ProjectPage(this.root.page()) : this;
}
```

A test asserts the outcome the flow should reach, rather than branching on it.
Its web-first assertion is what waits for the next page:

```ts
const created = await dialog.create();
assert(created instanceof ProjectPage); // node:assert, which narrows the type
await expect(created.heading).toBeVisible();

// Or, when the test expects the dialog to remain open, with the validation error:
const rejected = await dialog.create();
assert(rejected === dialog);
await expect(rejected.nameError).toBeVisible();
```

## State facts in descriptions and reasons

When a page object is marked for ayme, an agent reads its descriptions and,
for an action that cannot run now, the reason. Each should carry a fact about the
page object: what the action causes, who may do it, why it cannot run. The
agent decides its next step itself.

A reason states only what its predicate checked. A hidden Save button alone
does not say why it is hidden, so the predicate checks the cause, the
editor's Archived badge, and the reason states it.

```ts
// ❌ Each tells the agent what to do.
@ayme.action({
  available: async (self: ProjectEditor) =>
    (await self.archivedBadge.isHidden()) ||
    "This project is archived. Call restore first, then save.",
  description: "Saves the project. Leave out the fields that stay as they are.",
})

// ✅ Each states a fact.
@ayme.action({
  available: async (self: ProjectEditor) =>
    (await self.archivedBadge.isHidden()) ||
    "This project is archived, and an archived project cannot be saved.",
  description: "Saves the project and keeps the editor open.",
})
```

## Compose actions

An action can use its children, through their actions and their locators. A
call that moves the user out of the action's boundary comes last, and the
action returns what that call returns:

```ts
// On ProjectsPage:
async createProject(name: string) {
  const dialog = await this.openNewProjectDialog();
  await dialog.nameInput.fill(name);
  return dialog.create();
}
```

An action makes only the decisions its name and parameters state. When the
app asks for a decision the caller has not stated, such as a confirmation, an
offer that follows a save, or a prompt to discard changes, the action stops at
that boundary and returns it. Answering is the caller's next action, on the
component the action returned.

```ts
// On ProjectPage:
// ❌ Answers a question its caller never answered.
async deleteProject() {
  await this.deleteButton.click();
  await this.confirmDialog.confirm();
  return this;
}

// ✅ Stops where the app asks, and returns the dialog.
async deleteProject() {
  await this.deleteButton.click();
  await this.confirmDialog.root.waitFor();
  return this.confirmDialog;
}
```

When the question may not come, return the union of the dialog and where the
action otherwise leads, as
[Return where the user continues](#return-where-the-user-continues) describes.
