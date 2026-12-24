# Experimental APIs

The APIs that may change or be removed in a later release, and how each is marked.

An experimental API's declaration carries the TSDoc `@experimental` tag, which your editor shows, and its documentation opens with a note that links here.

- `createAyme` in `@ayme-dev/ayme/playwright`: creates a runtime over a Playwright `Page` in Node. The runtime it returns and its types, `PlaywrightAyme` and `PlaywrightAymeOptions`, are experimental with it. See [createAyme](ayme.md#createayme) for the Page Object classes it takes.
