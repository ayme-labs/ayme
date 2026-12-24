# Session package

The Session of the `ayme` command: one running ayme connected to one browser, in a background process that the commands of its project folder talk to. It is private; [the CLI](../cli/src/session.ts) bundles it. Why a Session exists: [ADR-0069](../../docs/adr/0069-a-projects-page-objects-run-in-node-in-a-session-beside-the-developers-browser-automation.md). A Session keeps the numbered rules of the spec, issue [#1484](https://github.com/ayme-labs/ayme/issues/1484) "The ayme command runs a project's Page Objects in Node, beside the developer's browser automation".

The slices of `src/`, from the bottom up, each in `domain`, `application` and `infrastructure` layers:

- `session`: the Session itself. `domain` holds what a Caller asks and what it is answered, with the answers' sentences ([`answers.ts`](src/session/domain/answers.ts)); `application` holds the Session ([`session.ts`](src/session/application/session.ts)) and its two seams, the browser ([`sessionBrowser.ts`](src/session/application/sessionBrowser.ts)) and the build of its Page Objects ([`pageObjectsBuild.ts`](src/session/application/pageObjectsBuild.ts)).
- `page-objects`: the build seam, on the project's own `@ayme-dev/ayme` ([`projectAyme.ts`](src/page-objects/infrastructure/projectAyme.ts) says why).
- `playwright`: the browser seam on [`@ayme-dev/browser`](../browser/AGENTS.md), and the Session as a Tab's Host. Its `infrastructure/live/` drives a real browser; the plain logic beside it, such as the start errors' sentences, is tested without one ([docs/testing.md](../../docs/testing.md#code-a-real-browser-runs)).
- `e2e`: a spike, the browser seam on the project's own [e2e](https://e2e.com), taken instead of `playwright` when [`projectE2E.ts`](src/e2e/infrastructure/projectE2E.ts) says the project tests with it. It borrows `playwright`'s Tab Host; [`chromiumEngine.ts`](src/e2e/infrastructure/live/chromiumEngine.ts) holds every use of what e2e does not promise.
- `process`: the background process and the commands' side of it. `ayme open` and `ayme attach` claim a Session's name in the folder, in the user's cache folder ([`record.ts`](src/process/infrastructure/record.ts)), for the process they spawned, which answers the start over its IPC channel ([`background.ts`](src/process/infrastructure/background.ts)); other commands reach that name's newest live claim over its local socket.
- `src/index.ts`: the front door, for the CLI.
- `testing/`, beside `src/`: a real Session on a scripted browser ([docs/testing.md](../../docs/testing.md#test-only-code)).

The checks: [`eslint.config.js`](eslint.config.js), which [`src/layout.check.test.ts`](src/layout.check.test.ts) checks.

Nothing checks these:

- Hand the CLI only promises and plain data from `src/index.ts`, so the CLI, which lint keeps free of Effect, needs none of its types.
- Let the CLI only print this package's sentences, so each wording has one place: the Session's answers in its `domain` ([`answers.ts`](src/session/domain/answers.ts)), and why a start failed beside the code that finds it.
- Answer every request: one that cannot be carried out is answered `ok: false` with why, since a command must never wait for an answer that cannot come (rule 1).
- The command's end-to-end fixture reads the `pid` of the folder's newest record (`sessionProcess` in [`aymeCommand.ts`](../../apps/mcp-fixture/tests/aymeCommand.ts)): change both together.
- Flows are written with Effect 4; [the recorder's notes](../recorder/AGENTS.md#effect) say which documentation to use.

## Adding to a Session

- A command: a member of `SessionRequest` ([`requests.ts`](src/session/domain/requests.ts)), its answer in `ask`, and its word in the CLI's [`readCommand.ts`](../cli/src/readCommand.ts). The process carries any request through unchanged, and the CLI prints every answer through [`answer.ts`](../cli/src/answer.ts).
- Something the browser does or tells: a member of `SessionBrowser` or `HostedTab`, carried out by the stock adapter and the scripted browser alike.
- A rule: in the Session, with a test through its interface on the scripted browser.

## Testing

How to run tests here, and what each lane measures: [docs/testing.md](../../docs/testing.md#local-runs-and-ci).

- [`src/session.test.ts`](src/session.test.ts) tests the Session through its interface on the scripted browser, `startScriptedSession` from `testing/`: the orderings of a Session's rules, which are slow and unreliable to make happen in a real browser.
- [`process.integration.test.ts`](src/process/infrastructure/process.integration.test.ts) serves a Session on the scripted browser in the test's own process and reaches it as a command does.
- Keep the functions under `infrastructure/live/` short: no test this package's CRAP score counts runs them ([docs/testing.md](../../docs/testing.md#code-a-real-browser-runs)).
