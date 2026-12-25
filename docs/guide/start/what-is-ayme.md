# What is ayme

ayme turns the Page Object Models from your Playwright tests into tools that coding agents call in the running page, and records a flow you click through once so your agent can write page objects and a test from it.

## Start with your agent

Paste one of these into your coding agent, such as Claude Code, Codex or Cursor.

To let your agent call your Page Objects while it works:

```text
Install the ayme skill with `npx skills add "ayme-labs/ayme#main" --skill ayme`, then set up ayme in this project so you can call my Page Objects.
```

To record a flow yourself and have your agent turn it into page objects and a test:

```text
Install the ayme-capture skill with `npx skills add "ayme-labs/ayme#main" --skill ayme-capture`, then set up the Recorder so I can record a flow.
```

The agent asks before it installs or changes a package. [Connect an agent](../guides/connect-an-agent.md#set-up-your-project) lists the steps it takes, and [ayme capture](../guides/recorder.md) covers recording.

## Your Page Object Models become tools

A Page Object Model describes a page, or a part of one, through the elements and actions it provides. Your agent marks the model and the actions to expose. Each marked action becomes a Page Object Tool, named after its class and method and typed from the method's signature. The model stays the source of the behavior, and the same class keeps working in your Playwright tests.

## What your agent gets

Your agent runs your Page Objects with the `ayme` command, beside its own browser automation, such as Playwright CLI, Playwright MCP, agent-browser or Chrome DevTools MCP. The command starts a Session, which runs them in Node, on your project's own Playwright, against the browser the agent drives, so nothing of ayme has to be in the page. The agent gets:

- the Page Object Tools of every Page Object currently on the page;
- the Page Object Tree, which shows those Page Objects, each with the id its tools take.

A Page Object Tool answers the agent with its result, whether the page settled, and how the Page Objects changed.

## The Inspector

The Inspector shows your page's Page Objects and its tools, and lets you run those tools by hand. It shows a Session in a window of its own or in your Agent App's chat. The [Inspector guide](../guides/inspector.md) shows how to open each.

![The Inspector window on its Page lens: the page's Page Objects, the actions and children of ListPage, and two Runs from a coding agent](../images/inspector-page.png)

## The Recorder

`ayme capture` opens your app in a browser beside the Recorder window. You click through a flow once, and the Recorder saves the pages, each step, what each step changed, and a Playwright trace. Your agent reads the recording with the `ayme-capture` skill and writes page objects and a test from it. The [ayme capture guide](../guides/recorder.md) shows how to record.

![The Recorder window during a recording: a page heading, steps with what each changed, a change without a step, and a discarded step](../images/recorder-page.png)

## Your data stays with you

ayme runs entirely on your machine, in the Node processes you start. It has no backend and no account, and it sends nothing to ayme.
