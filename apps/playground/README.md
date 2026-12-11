# ayme playground

The hosted playground, where a visitor sees what ayme does before installing
anything: a small list app with the real Inspector over it. The visitor sees
the app's Page Objects in the Inspector, runs their Page Object Tools from
it, watches the app change and reads each Run in the Runs log. No agent and no
`ayme mcp` is involved. It is published at
[ayme.dev/playground](https://ayme.dev/playground/) and
[ayme-labs.github.io/ayme](https://ayme-labs.github.io/ayme/). This README is
for people reading the repository; visitors follow the text on the page.

```
ayme/pom/    the demo's Page Objects: ListPage, ListItem, ArchiveDialog and
             their base class
src/demo/    the list app and the view of its Page Object source
src/host/    the page as the Host of its own document, and what the page
             says when the Host cannot start
vite/        the app's Vite plugins: the Page Object compiler, and the tag
             manager of the ayme.dev copy
tests/       the end-to-end test, and the server of the builds it loads
```

## How it works

The playground Host reuses the engine a Session uses: `src/host/host.ts`
starts ayme's Node Host over a Playwright Lite page of the document, with
Playwright Lite's `selectors`, and the demo's Page Objects. The header, the
code view and the Inspector carry ayme's excluded-subtree attribute,
`data-ayme-exclude`, so ayme reads and acts on the demo alone.

Once the Host has started, `src/main.ts` mounts the Inspector's panel in the
page with `mountInspectorWithPort` from `@ayme-dev/inspector`, over the Host's
Inspector port: the panel an app's page shows, which floats, docks, resizes,
collapses to its logo and remembers which, here fed by the Host instead of by
an ayme runtime in the page. When the Host cannot start, the page says why and
shows no Inspector.

The page fills the width it has: the viewport, less the dock's room when the
panel is docked to a side, which the panel reserves on the page's root. On a
visit to a viewport 1100px or wider, `src/main.ts` docks the panel right: the
app keeps a phone's width beside it at 1100px, 362px, and grows wider above.
Narrower, the panel floats at the top right, over the right part of the app;
the view switch sits at the left, clear of it, except on a phone, where the
panel covers it. Each visit takes the placement for its width until the
visitor chooses one, which holds on later visits. The panel lets the Runs it
starts click through it
([Experimental APIs](../../docs/guide/reference/experimental-apis.md#the-inspector-over-a-port)),
so a Run reaches the app where the floating panel covers it; here only the
panel starts Runs.

The page imports `@ayme-dev/ayme/internal` at runtime, which
[the reference](../../docs/guide/reference/ayme.md#entries) tells applications
not to do, and uses `mountInspectorWithPort`, an
[experimental API](../../docs/guide/reference/experimental-apis.md). The
playground is ayme's own first-party page, released with the packages from the
same commit, so it may: no public API yet starts a Host on a page the caller
supplies, and what this page needs is what such an API would offer.

The switch above the app shows its Page Object source, the files in
`ayme/pom` as they are. The app stays on the page beside the code, a scroll
away, so a tool run from the Inspector still acts on it and scrolls it back
into view. On the ayme.dev copy, the page reports each view switch and each
top-level Run to the landing's Google Tag Manager (`src/analytics.ts`).

## User interface

The demo UI is built from [shadcn-vue](https://www.shadcn-vue.com/) components
copied into `src/components/ui`, on Tailwind CSS v4 with the default Neutral
theme in light mode. The one exception is an item's name, a plain button that
renames it, since no Button size is text with no padding. The app carries no
custom CSS: `src/style.css` holds only the Tailwind import and the theme
tokens. Add components with the shadcn-vue CLI or by copying the upstream
source, so each stays upstream's and can be updated by copying it again.

## Running

From the repository root, inside its Devbox shell. The page reads the built
`@ayme-dev/ayme` and `@ayme-dev/inspector`; this builds them, then serves the
playground at <http://127.0.0.1:4190/>:

```sh
pnpm exec turbo run dev --filter=@ayme-dev/playground
```

After a change to ayme or the Inspector, run it again.

`pnpm -C apps/playground test` runs the unit tests: the list app, the view
switch and the analytics. The end-to-end tests build ayme and the Inspector,
which the page's build reads, then build the playground for each address it is
deployed to, `/ayme/` and `/playground/`, serve the builds there, and drive
the page and the Inspector through the Inspector's page objects; CI runs them
in the E2E lane:

```sh
pnpm exec turbo run test:e2e --filter=@ayme-dev/playground
```

## Deploy

[`deploy-playground-and-docs.yml`](../../.github/workflows/deploy-playground-and-docs.yml)
builds the playground for GitHub Pages at `/ayme/` and for ayme.dev at
`/playground/`, with the docs at `/ayme/docs/`, and deploys them from `main`.
On a pull request that changes the playground, a package it builds from, the
docs or the workflow, it builds the site without deploying it.
