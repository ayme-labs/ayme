---
status: deprecated
supersedes: ADR-0070
---

# A Page Object Tool gives every Caller one short answer, its Run records what the Caller received, and a Run waits only for its action and the Settled Page

## Why

ADR-0070 gave agents a short answer and kept the full action result, with its Change Record, for application code, the Inspector in the page and the Goal Loop. The Change Record and the Goal Loop are gone. The Inspector's Runs log is there to show a developer what the agent got, and it showed a result the agent never received: the full result, or nothing at all for a refused call.

An action that starts a full page load, such as a sign-in, can go on working on the page the load brings. A Run in a Host whose runtime ends with its document has to answer at the load's start. A Session outlives the load, so its Run answered at the load's start too while the action went on: the next Run could act on the page at the same time, and what the action returned or threw after the load was lost.

## Decision

A Page Object Tool gives every Caller the same answer: an agent through WebMCP publication or a Session's `ayme` commands, application code through `ayme.tools.run` (ADR-0031), and the Inspector. The answer says whether the page settled, what the action returned, the URL when the action changed it, and how the Page Object Tree changed. A page whose new document is still loading has not settled.

- The change is told in the Page Object Tree: the Page Objects that appeared, in full with their ids, those that went away, and the values that changed.
- A refused call answers with its Availability Reason alone. A failed one answers with what failed, whatever the action threw, and, when the Page Object Tree changed while it ran, the change in the same tree, so the Caller sees how far a half-run action got.
- Every channel takes the Page Object Tools and their answers from one source. A channel chooses only the form: WebMCP writes a failure as an error result, a Session prints text, and application code gets the answer or the error.
- A Run records what its Caller received. A succeeded Run keeps the answer as its result. A failed Run keeps the error and the Page Object Tree change it carried. A refused call is a failed Run with the refusal, whether the tool is unavailable or the Caller's channel offers no tool by that name. When the Host answers the Caller with another error than the Run's own, as when the action's code left an error uncaught, the page started loading, a dialog opened or the tab closed, the Run records that error, even while the action goes on, and keeps beside it the error the Run had failed with, if any. A child Run's Caller is its parent, so a child keeps how it ended. The Inspector's Runs log shows each.
- A Run waits for its action to return and for the Settled Page, in every Host, so an action's own waits are the only ones a Page Object author reasons about. Waiting for the screen an action leads to belongs to whoever drives the browser.
- After an action that started a full load, the answer in every Host gives the URL that is loading and says the page has not settled. The Caller reads the page again to learn where the load led. An action that fails after the load answers with its error alone.
- A Host whose runtime ends with its document, as the browser runtime's does, answers at the load's start. A Host that outlives the load, such as a Session, keeps the Run until the action returns, with what it returns or throws, so the next Run on the page starts after it. A Run's only time limits are its action's own.

## Considered and rejected

- ADR-0070's split: the short answer for agents, and the full action result for application code, the Inspector and the Goal Loop. The full result carried the Change Record, which went with the Goal Loop that read it, and a Runs log built on it showed a developer an answer the agent never got.
- Record both answers in a Run, the full result beside the agent's. A developer would read two answers per Run, and the first one would still differ from the agent's.
- Leave out of the Runs log a refused call of a tool the Caller's channel does not offer. The agent got that refusal, and the log is where a developer looks for a wrong call.
- Keep the Change Record and cut it shorter. Its unit is the element with its ref, which is the page again, and the refs look like the browser automation's.
- List the available tools, point to the next one, or add advice to the answer. The tool list already carries them, and an answer that instructs the agent competes with the skill.
- A Playwright-style wait after the action, for a navigation or load it started. Built and measured on a prototype: every eval arm got several seconds slower, and the answers did not improve.
- An action that waits for the screen it leads to. A Page Object knows itself and its own children, and waiting for the next page belongs to whoever drives the browser: the agent's browser automation, or a test's next assertion.
- A wait for the presence predicate of the Page Object the action returns. Built on a prototype and then in ayme, where it removed empty answers after a sign-in. Removed so that an action's own waits stay the only ones a Page Object author reasons about.

## Cost

A Caller learns from the answer what changed in the Page Objects; for the rest of the page it reads the page itself. Application code that read the full action result reads the Page Object Tree change instead. Each Page Object Tool call reads the Page Object Tree before the action and, unless the action started a full load, after it. After an action that starts a full load, the Caller makes one more call to read the new page. On a Host that outlives a full load, an action that goes on waiting after the load holds its page's Runs for as long as it waits. The same action answers differently after a full load depending on its Host: the browser runtime answers before the action returns, without what it returns; a Session answers after, with it.
