# Experimental APIs

The APIs whose shape is not settled yet, and what that means for code that uses them.

An experimental API belongs to a feature ayme keeps but whose shape is not settled yet: its names, options and behaviour may change in any release, without a migration note. Its declaration carries the TSDoc `@experimental` tag, which your editor shows; an experimental CLI flag is marked in its command's usage text instead. Its documentation opens with a note that links here.

## Peeks

- `ayme.peek(read, name, id?)` in `@ayme-dev/ayme`: adds a Peek, in [`ayme.peek`](ayme.md#aymepeek).

## The Goal Loop

- `goalLoop` in `@ayme-dev/ayme`: the runtime option that turns the Goal Loop and its `goal` tool on, in [Goals with Jev](../guides/goals-with-jev.md).
- `decisionEndpoint(url, options?)` in `@ayme-dev/ayme`: the decision function that posts each step to your Decision Endpoint, in [`decisionEndpoint`](decision-endpoint.md#decisionendpoint).
- `createDecisionEndpoint(options)` in `@ayme-dev/ayme/server`: the Decision Endpoint's handler, in [`createDecisionEndpoint`](decision-endpoint.md#createdecisionendpoint).

## WebMCP publication

- `webMCP` in `@ayme-dev/ayme`: the runtime option that publishes the runtime's tools through WebMCP, to an agent that runs in the browser, in [Publish tools](../guides/publish-tools.md).
