# How agent browser tools decide that a page has settled after an action

Research for [#1043 "Every action waits at least 250 ms to settle: research how other agent browser tools decide a page has settled"](https://github.com/ayme-labs/ayme/issues/1043). It is input to a decision, not the decision.

Sources were read on 2026-12-23, each at the commit its links name. **Measured** marks what I ran, **inference** what I concluded without a source that says it.

## The answer

**No tool here waits for the DOM to go quiet.** They wait for the work the action started: a navigation, a request, a scroll.

| Tool                          | After a click, it waits for                                                     | Fixed delays and limits                                                                          | Click that changes nothing, measured                    | What the agent is told when the wait gives up   |
| ----------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ----------------------------------------------- |
| **ayme** (`dev`)              | no DOM change, animation, transition, scroll or resize event for a quiet window | 250 ms quiet, 2 s at most                                                                        | not measured here; at least 250 ms by design            | `settled: false`, no reason                     |
| **Playwright MCP**            | a fixed sleep, then the requests seen meanwhile                                 | 500 ms always. A navigation: `load`, 10 s at most. Other requests: 5 s at most, then 500 ms more | 540, 543 ms                                             | nothing                                         |
| **Playwright CLI**            | the same code as Playwright MCP                                                 | the same                                                                                         | not measured; same code                                 | nothing                                         |
| **agent-browser**             | scrolling to stop                                                               | two animation frames; if something scrolls, 150 ms without a scroll, about 3 s at most           | 91, 96 ms, of which about 43 ms is starting the command | a warning that the page is still scrolling      |
| **agent-browser `--observe`** | the above, then the requests the action started                                 | none without a request; else 100 ms quiet after the last one, 1.5 s at most                      | 85, 93 ms, same start-up                                | which requests are still open, and which failed |
| **Playwright** `click`        | a top-level navigation the click started, until it commits                      | none; the action's timeout                                                                       | 32, 58 ms                                               | a `TimeoutError`                                |

- **Is a fixed quiet window right?** Not as the only signal. It charges every action, and still misses a request slower than the window.
- **Is 250 ms the right length?** No source here supports 250 ms or any other DOM quiet window. Today it also stands in for requests, so shortening it alone would lose changes ayme reports now.
- **Recommendation:** track requests first, then let an action that visibly started nothing answer early. See [What this means for ayme](#what-this-means-for-ayme).

## What I ran

One local page, one headless Chromium at a time (Playwright's build 1259), on a laptop. Tools: `@playwright/mcp` 0.0.88, `agent-browser` 0.45.1 and the Playwright that MCP package installs (1.67.0-alpha-2026-12-17). One click per cell, two for "nothing", so read the times as sizes, not benchmarks. agent-browser's include about 43 ms to start the command. The script and its page are not kept.

| The click                                        | Playwright         | Playwright MCP                                          | agent-browser | agent-browser `--observe`               |
| ------------------------------------------------ | ------------------ | ------------------------------------------------------- | ------------- | --------------------------------------- |
| does nothing                                     | 32, 58 ms          | 540, 543 ms                                             | 91, 96 ms     | 85, 93 ms                               |
| starts a 400 ms CSS transition                   | 45 ms              | 553 ms                                                  | 90 ms         | 91 ms                                   |
| adds an item after a 500 ms timer                | 41 ms, item missed | 547 ms, item there; 532 ms and missed in an earlier run | 94 ms         | 93 ms, no signal                        |
| fetches for 500 ms, reads the body, adds an item | 44 ms, item missed | 1060 ms, item there                                     | 88 ms         | 673 ms, "waited 566ms for 1 request(s)" |
| the same, but **never reads the body**           | 42 ms, item missed | **6046 ms**, item there                                 | 85 ms         | **1598 ms**, "still loading GET /api"   |
| fetches for 3 s                                  | 43 ms, item missed | 3550 ms, item there                                     | 91 ms         | 1612 ms, "still loading GET /api"       |
| fetches for 8 s                                  | 41 ms, item missed | 6038 ms, item missed, **nothing said**                  | 94 ms         | 1599 ms, "still loading GET /api"       |
| follows a link                                   | 48 ms              | 573 ms                                                  | 90 ms         | 202 ms                                  |
| follows a link whose server takes 3 s            | 3048 ms            | 3569 ms                                                 | 3113 ms       | 3219 ms                                 |

agent-browser's answer lists controls and headings only, so it does not show whether the item was there.

**A response the page never reads does not finish.** For such a `fetch`, Playwright fired `response` at 506 ms and no `requestfinished`; `requestfailed` came only when the page was left, at 6 s. With the body read, `requestfinished` came 1 ms after `response`. An empty 204 finished at once. This is why the row costs both tools their full limit.

## 1. Playwright MCP

The code lives in `microsoft/playwright`. The [`playwright-mcp` repository](https://github.com/microsoft/playwright-mcp/blob/e6d269a903f871649bea0a8e00bd85a3fe1b724e/cli.js#L18) is a wrapper around `playwright-core`.

**Mechanism:** [`waitForCompletion`](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/utils.ts#L20-L57), in this order:

1. Listen for every request of the page, then perform the action.
2. Sleep `timeouts.settle`, [500 ms by default](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/mcp/config.ts#L113), still listening.
3. If any request was a navigation, wait for the main frame's `load`, 10 s at most, and return.
4. Otherwise wait for the requests seen so far, 5 s at most in total. Documents, stylesheets, scripts, XHR and fetch must finish; the rest need only a response.
5. If there was any request, sleep the settle time again.

| The action started      | What happens                                    |
| ----------------------- | ----------------------------------------------- |
| nothing                 | 500 ms                                          |
| an animation or a timer | 500 ms, whatever its length: neither is watched |
| a request               | 500 ms, the request, 500 ms: up to about 6 s    |
| a navigation            | 500 ms, then `load`: up to about 10.5 s         |

- **Which tools wait:** [click](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/snapshot.ts#L91) and [drag](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/snapshot.ts#L125), [Enter](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/keyboard.ts#L38), and [typing that submits or goes key by key](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/keyboard.ts#L117). [Hover](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/snapshot.ts#L147), [select](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/snapshot.ts#L171), [check](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/snapshot.ts#L206), [fill form](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/form.ts#L22), plain typing and other keys do not.
- **What the agent is told:** nothing. Both limits swallow their timeout, so an answer after a full wait reads like any other. The agent sees a [diff against the last snapshot](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/response.ts#L353), and has [`browser_wait_for`](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/backend/wait.ts#L29) for text or a time.
- **Its length was made configurable, not justified.** [`--timeout-settle`](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/mcp/program.ts#L92) came with [microsoft/playwright#41924 "feat(mcp): make post-action settle delay configurable"](https://github.com/microsoft/playwright/pull/41924) (July 2026, in 1.62). It calls 500 ms "the right default for step-at-a-time driving" and gives no measurement.
- **A slow navigation** can fail the click itself: the click gets [5 s](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/mcp/config.ts#L110), and Playwright waits inside it for the commit (inference from the code; my 3 s link passed).

## 2. Playwright CLI

**The same wait.** [`playwright-cli`](https://github.com/microsoft/playwright-cli/blob/e21cc1fbaaff0f57dedc4e1a07f174978f729403/playwright-cli.js#L24) starts a daemon that runs [the same `BrowserBackend`](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/cli-daemon/daemon.ts#L98) as the MCP server, and its `click` command calls [`browser_click`](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/tools/cli-daemon/commands.ts#L253). So everything in section 1 holds, the 500 ms default included ([its README](https://github.com/microsoft/playwright-cli/blob/e21cc1fbaaff0f57dedc4e1a07f174978f729403/README.md#L907) documents `PLAYWRIGHT_MCP_TIMEOUT_SETTLE`). I read this and did not time it.

The difference is the answer: the CLI writes the snapshot to a file and prints a link, with the diff when it is small.

## 3. agent-browser

Two waits, and a caller opts into the second. This describes Chrome over CDP.

**Always: scrolling.** After an input that succeeded, [`after_input`](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/cli/src/native/scroll_settle.rs#L180) runs [`scroll-settle.js`](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/cli/src/native/scroll-settle.js) in the page. It watches two animation frames, and at least 32 ms when Chrome's smooth scrolling is on. If nothing scrolls, it ends. If something does, it waits for [150 ms without a scroll event, 3 s at most](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/cli/src/native/scroll_settle.rs#L44-L46). Key presses and typing at the focus first wait for [one frame and one task, 400 ms at most](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/cli/src/native/actions.rs#L12093-L12099).

**With `--observe`: requests.** The answer then carries a snapshot diff. Before taking it, [`settle_network_events`](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/cli/src/native/observe.rs#L656):

1. reads what the browser reported since before the action;
2. returns at once when no [XHR, fetch, script or document request](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/cli/src/native/observe.rs#L117) started;
3. otherwise waits until none is open and [100 ms passed without a request event, 1.5 s at most](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/cli/src/native/observe.rs#L96-L99). Requests that start meanwhile count too.

| The action started      | Without `--observe` | With `--observe`                  |
| ----------------------- | ------------------- | --------------------------------- |
| nothing                 | two frames          | two frames, then the snapshot     |
| an animation or a timer | not watched         | not watched                       |
| a request               | not watched         | up to 1.5 s                       |
| a navigation            | no wait of its own  | its document request, up to 1.5 s |

- **The slow link took 3.1 s even without `--observe`.** Its scroll check is a call into the page, and Chromium holds such calls until the navigation commits (inference).
- **What the agent is told:** [one line per signal](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/cli/src/output.rs#L1869), and none when nothing happened: `network: waited 566ms for 1 request(s)`, `network: still loading GET /api`, `network: failed …`, `page error: …`. JSON has `settled`, `waitedMs`, `requests`, `pending` and `failed`. Request URLs lose their query.
- **Its docs state the limit:** the wait ["is best effort; it ignores deferred timers and does not guarantee the DOM has rendered"](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/skill-data/core/references/commands.md#L83). They tell agents to [wait for the selector, text or URL they need](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/skill-data/core/references/commands.md#L226), and [not to use `networkidle` as a general wait](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/skill-data/core/SKILL.md#L165).
- **Both waits are new,** in [the 0.45.1 changelog](https://github.com/vercel-labs/agent-browser/blob/4afc37cda839e2b6c6811c8967cfea98e8193492/CHANGELOG.md#L9). I found no reason given for 100 ms, 150 ms or 1.5 s.

## 4. Playwright itself

**Before the action**, `click` waits until the element is [visible, enabled, stable and not inert](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/server/dom.ts#L445) and would receive the click. "Stable" means [the same box for two animation frames](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/docs/src/actionability.md#L93). It retries after [0, 20, 100, 100, then every 500 ms](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/server/dom.ts#L343). This is about one element, never the page.

**After the action**, `click` and `press` go through [`waitForSignalsCreatedBy`](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/server/frames.ts#L201):

1. perform the input;
2. in Chromium, make [one more protocol round trip](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/server/chromium/crPage.ts#L390), after which any navigation the input requested has been reported (the purpose is an inference);
3. wait for each [top-level navigation](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/server/frames.ts#L1817-L1862) to commit or fail. Commit means [the response headers arrived](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/docs/src/navigations.md#L176), not `load`.

| The action started                          | `click` waits for                             |
| ------------------------------------------- | --------------------------------------------- |
| nothing, a request, an animation or a timer | nothing more                                  |
| a navigation                                | its commit, within the action's timeout       |
| a navigation from a timer or after a fetch  | nothing: it was not requested yet (inference) |

**Load states:** [`waitForLoadState`](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/server/frames.ts#L719) returns at once if the current document already reached the state.

- `load` and `domcontentloaded` are the document's events.
- `networkidle` is [500 ms without a connection](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/packages/playwright-core/src/server/frames.ts#L1766), and [marked "DISCOURAGED"](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/docs/src/api/params.md#L1056). It fires once per document, so after a click that only fetches it says nothing new (inference from the same code).

Playwright's docs say of a loaded page: ["There is no way to tell that the page is `loaded`, it depends on the page, framework, etc."](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/docs/src/navigations.md#L59)

**Across the versions ayme supports** ([1.29 to 1.66](https://github.com/ayme-labs/ayme/blob/ad4c978cdecebc54b94bab4409bd053a0b443f0a/playwright-range.json)), from comparing these functions at every minor release:

- **1.29 to 1.45:** hover, double click, tap, check, `fill` and file upload wait for a navigation too ([1.45](https://github.com/microsoft/playwright/blob/4f3f6eecae490af444dd9298c9eaeb0c596915b7/packages/playwright-core/src/server/dom.ts#L447)). `selectOption` did only up to 1.41.
- **From 1.46:** only `click` and `press` do ([1.46](https://github.com/microsoft/playwright/blob/99a36310570617222290c09b96a2026beb8b00f9/packages/playwright-core/src/server/dom.ts#L454)). For both, the docs announce that [skipping the wait will become the default](https://github.com/microsoft/playwright/blob/fc76d166768430e7303e7580ba1dfdf9b0fb06a0/docs/src/api/params.md#L70).
- **The rule itself is the same** in 1.29 and 1.66: top-level navigations, until commit. So is the 500 ms of `networkidle`.

So ayme cannot count on Playwright to wait for a navigation after anything but a click or a key press.

## What this means for ayme

ayme answers with what changed, so it needs some wait. Playwright and plain agent-browser do not: their agent reads the page later. The closest match to ayme is agent-browser's `--observe`.

ayme watches [DOM mutations and transition, animation, scroll and resize events](https://github.com/ayme-labs/ayme/blob/ad4c978cdecebc54b94bab4409bd053a0b443f0a/packages/ayme/src/in-page/page/activity.ts), and [waits for 250 ms without one](https://github.com/ayme-labs/ayme/blob/ad4c978cdecebc54b94bab4409bd053a0b443f0a/packages/core/src/observation/waitForSettled.ts), [after every action](https://github.com/ayme-labs/ayme/blob/ad4c978cdecebc54b94bab4409bd053a0b443f0a/packages/ayme/src/in-page/page/actions.ts) (#1043 names this file's old path). No ADR in force sets these times: [ADR-0024](https://github.com/ayme-labs/ayme/blob/ad4c978cdecebc54b94bab4409bd053a0b443f0a/docs/adr/retired/0024-core-owns-the-meaning-of-a-settled-page.md), which gave core the rule, is retired, and gave no reason for 250 ms.

**A gap I found on the way:** ayme answers `settled: true` while a CSS transition or animation longer than 250 ms still runs. The browser sends an event when it starts and when it ends, and nothing between, so the 250 ms pass in the middle.

I ran this on ayme itself at `ad4c978`: a throwaway runtime test called a Page Object Tool that clicks a menu button, once per case, in headless Chromium. Every run in the first four rows answered `settled: true` after 370 to 393 ms. The page, read right after the answer, was 327 to 336 ms past the click, with the motion still running.

| The click starts                                                                                        | What `changes` showed                                            | What was missing                                            |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------- |
| a menu of three items growing from height 0, 400 ms                                                     | all three items, menu at 90 of 120 px                            | nothing                                                     |
| the same over 1 s or 3 s, or as a 1 s animation                                                         | **one item of three**                                            | the two items still clipped                                 |
| a menu sliding in over 400 ms or 1 s, or fading in over 1 s                                             | all three items, though off its place or see-through             | nothing                                                     |
| a menu that gets its items on `transitionend`, 400 ms, 1 s or 3 s; or a list that is removed on it, 1 s | only the change made at the click                                | **the end state**: no items, or the closed list still there |
| an endless spinner, 1 s a turn                                                                          | `settled: true` after 393 ms, the label the click changed        | nothing                                                     |
| an endless spinner, 200 ms a turn                                                                       | **`settled: false` after 2,091 ms**, the label the click changed | nothing                                                     |

So the agent gets a state from the middle, marked as settled. It matters when content appears, is uncovered or goes away as the motion ends. A menu whose items are all in place from the start reads right.

No test or comment I found says this is on purpose. `waitForSettled` says only that work starting after the quiet window is not seen; this motion starts before it. An early test expected `settled: true` for a dialog with a 300 ms fade, but not that the fade had ended; it went away with the Browser Tools in [#1648 "feat!: remove the structural view, the Browser Tools, the Custom Tools and the Change Record"](https://github.com/ayme-labs/ayme/pull/1648).

**Closing it** (inference, not built): `document.getAnimations()` listed the running motion in every one of these runs. Before it answers, ayme could wait until no animation with an end is running.

- **Endless spinner:** it has no end (`getComputedTiming().endTime` is `Infinity`), so skipping those costs such a page nothing. Without that skip, every action there would take the full 2 s and answer `settled: false`. The same check could stop a fast spinner from costing 2 s, as it does today.
- **Finite motion:** the action waits until the motion ends plus the quiet window, about 650 ms for a 400 ms menu instead of 250 ms. Motion longer than about 1.75 s would answer `settled: false` at 2 s, which is true but slower. A long finite one, such as a 10 s progress bar, would slow every action while it runs.

### The options

|                                                  | A click that changes nothing             | What could go wrong                                                                                                |
| ------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **A. Keep 250 ms as it is**                      | 250 ms                                   | A request or timer slower than 250 ms is missed, and the answer still says `settled: true`                         |
| **B. Only shorten it, say to 100 ms**            | 100 ms                                   | Changes that come 100 to 250 ms after the click are lost: fast requests, debounced inputs. ayme reports them today |
| **C. Track the action's requests, keep 250 ms**  | 250 ms                                   | A long poll takes the full 2 s; timers are still missed                                                            |
| **D. C, then answer early when nothing started** | about two frames, 16 to 35 ms (estimate) | A timer of up to 250 ms that shows nothing at first is missed. ayme catches it today                               |
| **E. Playwright MCP's way**                      | 500 ms                                   | Twice today's cost, up to about 10 s after a navigation. Timers over 500 ms are still missed                       |
| **F. A setting for the length**                  | the user's choice                        | One more public option, and the default still has to be right                                                      |

- **D in detail:** after two frames, answer if there was no activity, no request is open, no finite animation runs and nothing has `aria-busy="true"`. Otherwise wait for the quiet window, as today.
- **On the numbers in #1043:** D would save about 215 ms of the 1423 ms click on 5000 rows, B 150 ms. On a small page the wait is most of the call.
- **Something close to E was tried.** The retired [ADR-0078](https://github.com/ayme-labs/ayme/blob/ad4c978cdecebc54b94bab4409bd053a0b443f0a/docs/adr/retired/0078-a-page-object-tool-gives-every-caller-one-short-answer-its-run-records-what-the-caller-received-and-a-run-waits-only-for-its-action-and-the-settled-page.md) rejected "a Playwright-style wait after the action, for a navigation or load it started": every eval arm got several seconds slower, and the answers did not improve. MCP's limits explain times of that size (inference).

### Recommendation

1. **C first.** It fixes wrong answers; D and B only save time.
2. **Then D, behind an eval run.** Before it, record in the eval how long after each action the last change came. That shows how many changes D would lose, which nothing I read can tell.
3. **Not B alone.** agent-browser's 100 ms is no argument for it: that window starts after a request, and is not about the DOM.
4. **Keep 250 ms as the window after activity** until that recording says otherwise.

### What it means for #1197 and #495

The proposal under discussion for [#1197 "Agents still cannot see why the settle wait ended, or cancel it"](https://github.com/ayme-labs/ayme/issues/1197) and [#495 "A Settled Page waits for the page's in-flight work, not only for a quiet DOM"](https://github.com/ayme-labs/ayme/issues/495) has three parts.

- **Say why the wait ended, only when the page has not settled: supported.** agent-browser also stays silent on a quiet page. **One change:** once requests are tracked, "still changing after 2 s" is wrong for a page that is only waiting for a response. That needs its own reason, and can name the request, as in `still loading GET /api`, without its query.
- **Add no way to cancel: supported.** Neither tool offers one per call. MCP has a setting for the whole server.
- **Wait for the `fetch` and XHR calls the action started, within the same 2 s: supported, with three changes.**
  1. **Do not wait for `requestfinished` alone.** A page that never reads a response would cost the full 2 s and answer `settled: false`, though it is done. Count a request as over when its `response` arrives, and let that restart the 250 ms. The price: a body that takes longer than 250 ms to arrive is missed.
  2. **Consider scripts too,** as both tools do: a click that loads a route's code starts a script request, not a fetch. Playwright Lite [does not report scripts](https://github.com/enekesabel/playwright-lite/blob/402fe79cec27d1def8dce0605d60f0b4b7ca10f6/README.md#L564), so a Host on it would still miss them.
  3. **Expect the page's own polling to count.** Neither tool can tell it from the action's work, and both only cap the wait.
- **Waiting Playwright MCP's way costs more than its limits suggest:** it also adds the fixed 500 ms to every click.
- **Keep today's wait and only name the open request, the proposal's fallback: possible.** agent-browser does both: it waits up to its limit, then names what is open.
- **"Decide #495 before #1043": supported.** Until requests are tracked, the 250 ms does their job for the fast ones.

## What I could not find

- A reason or a measurement behind any of the fixed times: 500 ms, 5 s and 10 s in MCP; 100 ms, 150 ms and 1.5 s in agent-browser.
- How often real pages change between 100 and 250 ms after an action. No source has it.
- Firefox and WebKit: I ran Chromium only and did not compare the others.
