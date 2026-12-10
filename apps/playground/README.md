# ayme playground

The hosted playground, where a visitor sees what ayme does before installing
anything: a small list app with the real Inspector beside it. The visitor sees
the app's Page Objects in the Inspector, runs their Page Object Tools from
it, watches the app change and reads each Run in the Runs log. No agent and no
`ayme mcp` is involved. It is published at
[ayme.dev/playground](https://ayme.dev/playground/) and
[ayme-labs.github.io/ayme](https://ayme-labs.github.io/ayme/). This README is
for people reading the repository; visitors follow the text on the page.

```
ayme/pom/    the demo's Page Objects: ListPage, ListItem, ArchiveDialog and
             their base classes
src/demo/    the list app and the view of its Page Object source
src/host/    the page as the Host of its own document, and the wire to the
             Inspector's frame
src/inspector/  the script of the Inspector's frame
vite/        the app's Vite plugins: the Page Object compiler, and the tag
             manager of the ayme.dev copy
tests/       the end-to-end test, and the server of the builds it loads
```

## How it works

The page hosts ayme itself, on the engine a Session runs: `src/host/host.ts`
starts ayme's Node Host over a Playwright Lite page of the document, with
Playwright Lite's `selectors`, and the demo's Page Objects. It ignores
everything that is not the demo, the Inspector's frame included, by its
`data-site-chrome` attribute.

The Inspector is the Inspector's external build, the page a Session serves to
its window, unchanged, in a frame (`inspector.html`). That build talks to a
Session's process over a WebSocket; here the frame's `WebSocket` is a pipe to
the Host in the parent window (`src/host/inspectorWire.ts`), which speaks the
same frames, and a Run from it is started as the Inspector's Caller, as a
Session's is. The playground depends on no framework package, build plugin,
in-page Inspector panel or WebMCP publication: Vue is the demo's own
framework, and `vite/compilePageObjects.ts` compiles the Page Objects with
ayme's Page Object compiler.

What the page needs from ayme that is not public API, `@ayme-dev/ayme/internal`
and `@ayme-dev/inspector/external`, is the case a later public API for a page
that hosts the engine itself rests on.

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
source; do not hand-write new ones.

## Running

Run from the repository root inside its Devbox shell. The page reads the
built `@ayme-dev/ayme` and `@ayme-dev/inspector`, so build them first:

```sh
pnpm exec turbo run build --filter=@ayme-dev/playground^...
pnpm -C apps/playground dev
```

`pnpm dev` serves it at <http://127.0.0.1:4190/>. After a change to ayme or
the Inspector, build them again and reload.

`pnpm test` runs the unit tests: the list app, the view switch and the
analytics. `pnpm test:e2e` builds the playground for each address it is
deployed to, `/ayme/` and `/playground/`, serves the builds there, and drives
the page and the Inspector's frame through the Inspector's page objects; CI
runs it in the E2E lane.

## Deploy

[`deploy-playground-and-docs.yml`](../../.github/workflows/deploy-playground-and-docs.yml)
builds the playground for GitHub Pages at `/ayme/` and for ayme.dev at
`/playground/`, with the docs at `/ayme/docs/`, and deploys them from `main`.
On a pull request that changes the playground, a package it builds from, the
docs or the workflow, it builds the site without deploying it.
