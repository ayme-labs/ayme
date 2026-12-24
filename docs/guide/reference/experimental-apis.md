# Experimental APIs

The APIs that may change or be removed in a later release, and how each is marked.

An experimental API's declaration carries the TSDoc `@experimental` tag, which your editor shows, and its documentation opens with a note that links here.

- `createAyme` in `@ayme-dev/ayme/playwright`: creates a runtime over a Playwright `Page` in Node. Its tag also covers the runtime it returns and its types, `PlaywrightAyme` and `PlaywrightAymeOptions`, which carry no tag of their own. See [createAyme](ayme.md#createayme) for the Page Object classes it takes.
