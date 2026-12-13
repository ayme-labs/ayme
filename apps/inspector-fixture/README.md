# Inspector fixture

The Inspector's end-to-end tests and the fixture app they run against. It is
private and never published.

The tests run the Inspector the way a user does: a Session of the `ayme`
command opens a fixture page as its Tab and serves its Inspector window,
and the tests drive that window. The Session runs the Page Objects in
[`ayme/`](ayme/), the fixture's project.

```
app/          the fixture pages and the Vite config that serves them
ayme/         the fixture app's Page Objects, the project the tests' Session runs
dogfood/      the dogfooding project: the Inspector's own Page Object, for a Session on another Session's window
tests/        Playwright specs and fixtures, plus *.e2e.ts and their tests/e2e/ support
```

The pages:

- `/`: a list app with its Page Object, `ListPage`.
- `/models.html`: a to-do list whose items are child Page Objects.

## Running

Run from this directory inside the repository's Devbox shell. `pnpm test:e2e`
tests the built packages, so build first; Turbo's `test:e2e` task does. It runs
Playwright on Chromium against the fixture pages, served on a free port
(`AYME_E2E_PORT_INSPECTOR` overrides it). Each worker starts one Session
([`tests/session.ts`](tests/session.ts)) and attaches to its browser; a test
opens a fixture page in the Session's Tab and the Session's Inspector window in
a page of its own, and drives the panel through the Inspector's page objects
from `@ayme-dev/inspector/testing`. A test that calls Page Object Tools itself
calls them with `ayme call`, as an agent does. A window that never shows the
page's Page Object fails before any test assertion, with its own message.

`pnpm e2e` runs the [e2e](https://e2e.com) port locally. Its browser provider,
[`tests/e2e/aymeSessions.ts`](tests/e2e/aymeSessions.ts), starts one Session per
worker, and the runner drives that Session's browser: the fixture page is the
Session's Tab and the window a second tab. Its tests drive the window through
the Page Objects in [`tests/e2e/pom/`](tests/e2e/pom/). CI runs the Playwright
suite through `pnpm test:e2e`.

[`tests/dogfood.spec.ts`](tests/dogfood.spec.ts) runs a second Session in
[`dogfood/`](dogfood/) on the first Session's window, as the
[inspector-dogfood skill](../../.agents/skills/inspector-dogfood/SKILL.md)
does by hand.
