# ayme documentation

How to turn your app's Page Object Models into tools that coding agents call.

## Start

- [What is ayme](start/what-is-ayme.md): what ayme does with your Page Object Models and what an agent gets from it.
- [Install](start/install.md): the packages, what each one owns, and the supported versions of Node.js, Playwright and TypeScript.

## Guides

- [Page Object Models](guides/ayme-page-objects.md): mark a model and its actions, how tools are named, and how children and collections work.
- [The `ayme` folder](guides/ayme-folder.md): where your Page Objects live, the folder's tsconfig, and which of its files you commit.
- [Connect an agent](guides/connect-an-agent.md): let Claude Code, Codex, Cursor or another coding agent call your Page Object Tools with the `ayme` command, beside Playwright CLI, Playwright MCP or agent-browser.
- [ayme inspect](guides/inspector.md): see a Session's Page Objects and tools in a window or in your Agent App's chat, and run them by hand.
- [Coding agent skills](guides/coding-agent-skill.md): the skills ayme ships for your coding agent, what each is for and how to install it.
- [ayme capture](guides/recorder.md): record a flow in your app for your coding agent to turn into page objects and a test, with the commands, the problems it reports and its limits.

## Reference

- [`@ayme-dev/ayme`](reference/ayme.md): the decorators, the experimental `createAyme` over a Playwright `Page`, the runtime's tools and Page Objects, and the package entries.
- [Errors](reference/errors.md): the errors ayme reports, by where you meet them, with the cause and the fix for each.
- [Experimental APIs](reference/experimental-apis.md): the APIs that may change or be removed in a later release, and how each is marked.

## Upgrade

- [Upgrade](upgrade.md): what to change in your project when you move to a new release, newest first.
