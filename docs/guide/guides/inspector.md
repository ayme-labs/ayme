# ayme inspect

How to open the Inspector, which shows a Session's Page Objects and the tools, and lets you run them by hand.

## Open it

A [Session](connect-an-agent.md#sessions)'s Inspector opens in a window of its own or in your Agent App's chat. It comes with `@ayme-dev/cli`, and nothing of it has to be in your app.

### On a Session: `ayme inspect`

With a Session running, `ayme inspect` prints the address of its Inspector. Open that address in any browser:

```sh
npx ayme inspect
```

- It shows the Page Objects and the Page Object Tools of the tab the Session works on, and follows the browser to another tab.
- Hovering or selecting a Page Object highlights it on the page.
- Closing the window leaves the Session as it was. When the Session ends, the window says so; start a new one and run `ayme inspect` again.

### In your Agent App's chat: `ayme mcp`

An Agent App that shows MCP Apps, such as Cursor, Claude Desktop or T3 Code, shows the same Inspector in its chat. Register `ayme mcp` in your project's MCP configuration, such as `.mcp.json` for Claude Code:

```json
{
  "mcpServers": {
    "ayme": {
      "command": "npx",
      "args": ["ayme", "mcp"]
    }
  }
}
```

Then ask the agent to show you the Inspector. The Agent App shows it in the chat, and it works as the window of `ayme inspect` does.

- To pick a Session by name, add `-s=<name>` to the registration's `args`, or set `AYME_SESSION` in its `env`.
- The page the Agent App shows holds the key to the Session's Inspector, so whoever can read that page can use the Inspector until the Session ends. An Agent App that lets its model read MCP resources gives the agent that key.
- An Agent App that does not show MCP Apps gets only a sentence. Run `ayme inspect` for a window.

## The three lenses

The navigator has three lenses:

- **Page**: the Page Objects on the page, as a tree under the page itself. Inside a Page Object, what is not on the page shows muted and says "Not present" when you point at it.
- **Model**: every Page Object Model the page knows, those with a Page Object on the page first. A model's detail lists its Page Objects on the page, its actions and its declared [Page Object Children](ayme-page-objects.md#aymechild), each with its state on the page, such as `3 matches`.
- **Tools**: the Page Object Tools of the page. A tool that cannot run now shows dimmed, with its reason under its name; Run stays enabled, so you can check the refusal. A tool marked [destructive](../reference/ayme.md#destructive-actions) shows a Destructive mark beside its name.

Search covers every lens. Selecting anything opens its detail, and a tool's page also shows what your agent gets of it.

## Running tools

Every detail runs its tools through the same run card. For a Page Object Tool on several components, you pick the instance first:

![The run card for ListItem.mark: the instance picker, the state to set, Run, and the last result, Succeeded](../images/inspector-run-card.png)

A tab runs one tool at a time, so a tool you run waits for your agent's call under way there, and the other way round.

**Runs** lists every Run on the page, whoever started it: you from the Inspector or your agent. Each Run shows its clicks and fills before the result, its arguments, its result, and the Runs it started. Hover the target of a click or fill to highlight its element.

Your agent gets the same answers with the Inspector open or closed.
