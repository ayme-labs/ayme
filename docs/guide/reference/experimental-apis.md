# Experimental APIs

The APIs whose shape is not settled yet, and what that means for code that uses them.

An experimental API belongs to a feature ayme keeps but whose shape is not settled yet: its names, options and behaviour may change in any release, without a migration note. Its declaration carries the TSDoc `@experimental` tag, which your editor shows; an experimental CLI flag is marked in its command's usage text instead. Its documentation opens with a note that links here.

## WebMCP publication

- `webMCP` in `@ayme-dev/ayme`: the runtime option that publishes the runtime's tools through WebMCP, to an agent that runs in the browser, in [Publish tools](../guides/publish-tools.md).

## The Inspector over a port

- `mountInspectorWithPort` in `@ayme-dev/inspector`: mounts the Inspector's panel, which floats, docks, resizes and collapses, in a page that has no ayme runtime of its own, fed by the Inspector port of an ayme engine the page runs. Its `layout` option sets where the panel sits until a visitor chooses a placement on the site: `"float"`, the default, or docked `"left"`, `"right"` or `"bottom"`. While a Run it started runs, it lets clicks through to the page under it. The [hosted playground](https://ayme.dev/playground/) uses it; no public API gives a port yet.
