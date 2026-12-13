# Troubleshooting

The common reasons an ayme setup fails, by what you see.

## The build fails

- **`Unsupported Page Object Tool input type for …`**: an action takes a parameter type the compiler cannot describe, such as a function or a class instance. [Page Object Models](guides/ayme-page-objects.md#aymeaction) lists the supported types. When the type is an import, check that the tsconfig the message names resolves it, for example through its `paths`.
- **`Page Object Action … needs a name for every element of …`**, **`… takes two input fields named …`** or **`… have no type`**: a destructured parameter cannot be published as it is: an array pattern skips or nests an element or leaves a tuple element unbound, two input properties share a name, or an object pattern binds a name its type does not have, as an unannotated one does. See [Page Object Models](guides/ayme-page-objects.md#aymeaction).
- **`<file>: Could not find a tsconfig.json for this module.`**: the Page Object Model is outside every tsconfig. Add one.
- **`Unsupported Playwright config loader version …`**: reading your Playwright Test config needs `@playwright/test` 1.62 to 1.65. Install a version in that range.

## A Page Object has no tools

- **`<Class> has no compiler-derived ayme metadata`**: the compiler did not compile the class. Check that it is marked `@ayme`, lives in a `.ts` file, and that `experimentalDecorators` is on.
- **The tool is not in `ayme.tools.list()`**: the class is not registered, or its Page Object is not present: its [presence predicate](reference/ayme.md#page-object-presence) answers `false` for the current URL, or its [Page Object Root](reference/ayme.md#page-object-root) is not on the page. A page registered at setup is present only where its `present` says so, and a model declares its root with the decorator's `root` option, on its own class or a base class; a member named `root` alone anchors nothing. A predicate that throws makes the Page Object absent, and the next bullet says where its error shows. When the console shows `Cannot register the Page Object "<name>": …`, two different classes with one name are reachable, such as an `AccountMenu` in `projects/AccountMenu.ts` and another in `settings/AccountMenu.ts`. The message names both files. Rename one of the classes.
- **`Page Object Code threw on this Tab, so ayme leaves out what it reads:`**: Page Object Code, which is a `present`, `root` or `available` predicate, a child's getter or method, or a class's constructor, threw or rejected, so ayme left out what it would have read. In a Session, `ayme page-objects` and `ayme tools` print a block right after the Tab line, and after the build line when there is one. It has a line for each failure, naming the Page Object, the code and the error, and ending in the file and line of the code that threw. A child whose getter or method threw shows as `name: (threw, see above)` in the tree, where it would have been, never as `[]`:

  ```text
  Tab t1: Projects (http://localhost:5173/projects)
  Page Object Code threw on this Tab, so ayme leaves out what it reads:
  - LoginPage, SignUpPage, HomePage and 12 more: their present predicate threw ReferenceError: URLPattern is not defined. (ayme/pom/AppPage.ts:12)
  - Sidebar.links: its method threw TypeError: store is undefined. (ayme/pom/Sidebar.ts:30)
  Sidebar
    links: (threw, see above)
  This screen has 1 Page Object Tool: ayme -s=default tools lists it with its parameters.
  ```

  `ayme call` on a tool whose Page Object is absent for that reason is refused with the same sentence, not with "its Page Object is not on the page": `LoginPage.submit is unavailable: LoginPage: its present predicate threw ReferenceError: URLPattern is not defined. (ayme/pom/AppPage.ts:12)`. With `--json`, `data.pageObjectCodeFailures` lists the failures as `{ where, what, error, location }`, and is left out while none threw. The console, in a Session and through `createAyme`, gets the same sentence for each failure. Identical failures share one line, naming up to three Page Objects and then `and N more`, and `location` is left out when the code's file and line are unknown, as through `createAyme`, which knows no project folder to name them in. A constructor that throws when a Tab starts drops only its class. ayme's own diagnostics join the block when they leave something absent or unreadable: a root that matches several elements, a root or child that is not a Locator, a child Page Object that is not an object, and two classes sharing one name. The block's first line then reads `ayme leaves out what it can't read on this Tab:`, and `--json` leaves the diagnostics out.

- **The console shows `The Page Object class "<name>" declares no root and …`**: that class has no `root` and more than one instance. Two registered pages may both declare it, or it may sit below a collection. Its tools are withheld; the other classes keep theirs. Give the class a `root`.
- **The tool is listed with `available: false`**: its `reason` says why. `a click would not reach it; dialog "Delete" is in the way` names the element a click would hit instead of the Page Object Root by its role and accessible name, such as an open dialog. `a click would not reach it` alone means nothing in the way has a role to name it by, such as a plain `div` overlay. Any other string is what the action's [availability predicate](guides/ayme-page-objects.md#aymeaction) returned. When it threw, the reason is the sentence `<Page Object>.<action>: its available predicate threw <error>.` No reason means the predicate returned `false`. See [Availability Reasons](reference/ayme.md#availability-reasons).

## The agent cannot reach the page

These are for a coding agent that runs your Page Object Tools with the `ayme` command, as [Connect an agent](guides/connect-an-agent.md) sets up.

- **`No Session is open in <folder>.`**, or **`No Session named <name> is open in <folder>.`**: no Session runs in that folder under that name. When other Sessions run there, the message goes on with their names: `The Sessions open there are named: …`. Start one with `ayme open` or `ayme attach`, in the project's folder and with the same `-s=<name>` as the command, or use the name of one that runs. `ayme list` prints `No Session is open in <folder>.` too, as its answer rather than an error, when the folder has none.
- **The Session does not start, and names a package**: the project has no `@ayme-dev/ayme`, has it at another version than `@ayme-dev/cli`, or has no Playwright, or one older than the range [Connect an agent](guides/connect-an-agent.md#set-up-your-project) gives. Install the version the message names; for Playwright, one in that range.
- **`The Page Object compiler of the project's @ayme-dev/ayme, …, did not load: …`**: the message says what is missing. Without TypeScript, it says to install it; with TypeScript 7, it says to install `@typescript/typescript6`. See [Set up your project](guides/connect-an-agent.md#set-up-your-project).
- **`<folder> has no ayme/page-objects.ts.`**: list your Page Object classes there; see [Connect an agent](guides/connect-an-agent.md#set-up-your-project).
- **`The Page Objects of … did not build:`**: the build error follows, and no Session started. Fix it, then start the Session again.
- **`Page Object rebuild failed. Keeping the current Page Objects. …`**: an edit made the Page Objects fail to build, and the line names the first error, with as much of its file, line and column as the error gives. The tools listed are those the Tab runs now. Fix the error and save: the Session builds again and swaps the fixed Page Objects in, without a restart.
- **`Page Object rebuild failed on this Tab. Keeping its current Page Objects. …`**: the rebuild built, but this Tab could not take it, for the reason given, such as a constructor that throws on its page, which the line names with its class and error: `Basket: its constructor threw Error: no basket on this page. (ayme/pom/Basket.ts:5)`. The Tab keeps the Page Objects it runs; the next edit is tried again.
- **`The Page Objects' source cannot be watched, so an edit may not be rebuilt. …`**: ayme could not watch a folder of the Page Objects' source, for the reason given, such as the system's limit on watched files. Edits there may not reach the Session: raise the limit, or close and open the Session after an edit.
- **A Page Object's tools are missing**: its class is not listed in `ayme/page-objects.ts`, and no listed class reaches it; or it is not present on the Tab ayme works on. The first line of `ayme page-objects` names that Tab: the browser's most recently active one.
- **`ayme attach` fails with `Timeout 30000ms exceeded`**: check that the browser runs and that the address is its DevTools address. An open dialog also blocks the connection: Chrome answers no new connection while a dialog is open in one of its pages. Answer the dialog with the browser automation, then run `ayme attach` again. Connect the automation before an action can open a dialog, so it can answer it.
- **`No tab is open in the Session's browser.`**: open one with the browser automation.
- **`The page started loading <url> while ayme read it. …`**: the Tab started loading a new document, as after a sign-in, while the command read the page, so the command did nothing. Wait for the load with the browser automation, then run the command again.
- **`ayme open` cannot start Chromium**: install it for the project's Playwright with `npx playwright install chromium`.

## Playwright tests do not load

- **`TypeError: Cannot read properties of undefined (reading 'length')` at `_applyDecs`, then `No tests found`**: a Page Object class's first field is `abstract`, such as `abstract readonly path: string`, and the class has a decorated member, such as an `@ayme.child` getter. Playwright's test runner compiles decorators itself, and it drops that member's decorators along with the abstract field. Put an ordinary field above the abstract one in the class body, such as `readonly page: Page;`, and assign it in the constructor, as the [`AppPage` example](guides/ayme-page-objects.md#ayme) does; a constructor parameter property such as `constructor(readonly page: Page)`, or a `declare` field, is not enough. A Session builds the class either way, since ayme compiles Page Objects itself.
- **`Definitely assigned fields cannot be initialized here, but only in the constructor`**: the same cause, with a first field such as `readonly path!: string`. Put an ordinary field above it, as for the error above.

## ayme starts twice

- **`The ayme runtime already has an active owner`**: start ayme with `@ayme-dev/ayme/playwright` once for each Playwright `Page`.

[Errors](reference/errors.md) lists every message with its cause.
