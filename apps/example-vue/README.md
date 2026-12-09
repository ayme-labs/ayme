# ayme playground

This browser playground combines a functional list app with an ayme inspector so the same Page Object behavior can be exercised by a person or an agent. It is published at [ayme-labs.github.io/ayme](https://ayme-labs.github.io/ayme/) so developers can try ayme before adding it to their own project. This README is for people reading the repository; visitors follow the instructions on the page itself.

- The demo app lets you add items and archive them through a confirmation dialog.
- A switch above the app shows its Page Object code instead: the files in `ayme/pom` as they are, highlighted, and the `useAyme` call that wires them into `App.vue`, as the Vue guide sets them up. The app and the code sit side by side in a strip that scrolls sideways, so the app stays on the page, a scroll away, and a tool that acts on it scrolls it back into view. `ignore` keeps the switch and the code out of Structural Page State, and `scripts/verify-browser-output.mjs` allows the Page Object source in the output only verbatim, as the text the code view shows. `pnpm run build` builds the app twice, into `dist` with ayme and, with `--mode without-ayme`, into `dist-without-ayme` as a build without ayme, and the same script then checks the second output for any trace of ayme: the runtime, the compiled Page Object Models, their action descriptions and locator calls, Playwright and the Inspector.
- `ListPage` is a normal TypeScript class using `Page` and `Locator` types from Playwright. Vite bundles that same class for WebMCP and constructs it with the DOM-backed browser implementation.
- `@ayme` and `@ayme.action` choose the Page Object Tools. Tool descriptions come from the decorator.
- Registered page tools use their fully qualified POM method name, such as `ListPage.addItem`. Each class action is registered once across all its instances, such as `ListItem.archive`.
- An action of a rooted class receives an `id` (the instance's Page Object id, which the page state prints on its Page Object Root) followed by an `args` object derived from its TypeScript method parameters: `ListItem.archive({ id: "po3", args: {} })`.
- The bundler-neutral POM compiler reads the nearest `tsconfig.json` and derives each decorated method's input schema and each member declared `@ayme.child` or `@ayme.collection` as POM metadata. The Vite plugin is a thin adapter that places this metadata in the browser bundle. It derives nested, JSON-shaped object inputs too; the decorator does not duplicate parameter types or schemas.
- POM metadata also describes components constructed from a locator root, including repeated components exposed as paths such as `items[0].archiveButton`.
- `App.vue` calls `useAyme()` to own the runtime and lists `ListPage` in its `pageObjects` option to register it at setup. `ListPage` extends `AppPage`, the page base class whose `present` checks the URL against the page's `path`, and `ListItem` and `ArchiveDialog` extend `AppComponent`, whose `root` names their container, as the Page Object Models guide recommends.
- The runtime publishes the same registered tool objects to `document.modelContext` and the in-page debug console.
- The in-page Inspector (`inspector` in `App.vue`'s `useAyme`, off with `--mode inspector-disabled`) is a panel titled "ayme" that floats, docks left, right or bottom, or collapses to the ayme logo. Its navigator has three lenses: Page (the Page Objects on the page, or, through the button beside search, the Structural Page State an agent receives, each node tagged with the Page Object Child it maps to), Model (the Page Object Models the page knows) and Tools (the tools the panel can run now, published or not; the Custom and Browser Tools only while WebMCP is on). Selecting anything opens its detail, where the same run card runs its tools with a typed form; a tool's page and a structure node's detail also show "What the model sees", the definitions, page state and schemas an agent gets. Runs lists the runs made from the panel with their steps.
- The Inspector keeps its view live as the demo changes without recording anything an agent would see. It does not use framework bindings or element identity.
- The browser runtime is DOM-backed. It supports the locator operations used by the POM, including role/name lookup, filling, clicking, and visible/hidden waits, without requiring Playwright at runtime.

## Try with your agent

An agent reaches the playground through WebMCP publication only: the page publishes its Page Object Tools, `page_objects` and ayme's other tools to `document.modelContext`, and an agent that drives the page through WebMCP calls them there. The end-to-end tests run the shared [example certification](../example-certification/README.md)'s WebMCP check on the counter route: an agent reads the Page Object Tree with `page_objects` and runs a Page Object Tool. The [ayme setup skill](../../skills/ayme/SKILL.md) is for integrating ayme into your own project, not for trying the playground.

The hosted bundle initializes the pinned WebMCP polyfill before the Vue app starts.

## User interface

The demo UI is built from [shadcn-vue](https://www.shadcn-vue.com/) components copied into `src/components/ui`, on Tailwind CSS v4 with the default Neutral theme in light mode. The one exception is an item's name, a plain button that renames it, since no Button size is text with no padding. The app carries no custom CSS: `src/style.css` holds only the Tailwind import and the theme tokens, and layout is expressed with Tailwind utilities in the templates. Add components with the shadcn-vue CLI or by copying the upstream source; do not hand-write new ones.

## Application setup

Call the lifecycle API once in the application root, with the pages it registers:

```ts
import { useAyme } from "@ayme-dev/vue";
import { ListPage } from "#pom/ListPage";

useAyme({ pageObjects: [ListPage], webMCP: { enabled: true } });
```

`webMCP.enabled` turns publication on through `@ayme-dev/webmcp`, which the example depends on; it is off unless set. No page argument or application watcher is required. The counter page of the certification registers `CounterPage` in its `Counter` component instead, since the counter's presence is that component's lifetime, and disposal is automatic.

This example turns the Inspector on with `inspector: { demo: true }`, so each action pauses briefly and each click shows a cue. `App.vue` also passes `ignore` to keep the site header out of Structural Page State. These helpers support the demo and are optional for applications.

Disabling publication does not remove ayme or Page Object code from the bundle.

Run from this directory inside the repository's Devbox shell:

```sh
pnpm install
pnpm run typecheck
pnpm run test:e2e
```

The playground is also a Vue single-page app in the shared [example certification](../example-certification/README.md): its `/counter` route renders the counter contract page, and `/other` the page without Page Objects. `test:e2e` runs the certification and the playground tests below against the dev server and the production build (`test:e2e:dev`, `test:e2e:prod`). The browser test injects a minimal `document.modelContext`, verifies the two published tools and their compiler-derived schemas, exercises direct list interaction, then invokes the published collection Page Object Tool and the same tool through the debug console against the real DOM-backed runtime.
