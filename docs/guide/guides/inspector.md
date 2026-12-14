# ayme inspect

How to open the Inspector, which shows a Session's Page Objects and the tools, and lets you run them by hand.

## Open it

A [Session](connect-an-agent.md)'s Inspector opens in a window of its own or in your Agent App's chat.

### On a Session: `ayme inspect`

With a [Session](connect-an-agent.md) running, `ayme inspect` prints where the Session's Inspector is, and opens nothing:

```sh
ayme inspect
# The Inspector of the Session default is at http://127.0.0.1:53124/inspector.
# Open that address in a browser. It works until the Session ends.
```

Open the address in any browser, when you want it. The window is served by the Session's own process. In a browser other than the Session's, your browser automation never sees it. In the Session's browser, it is one more tab, which your browser automation can see but ayme never takes for its Tab. Nothing has to be in your app, and nothing more to install: the Inspector comes with `@ayme-dev/cli`.

- It shows the Page Objects and the Page Object Tools of the Session's Tab, and follows the browser to another Tab.
- Run a tool by hand from it. Runs records it as run by you from the Inspector. It is one Run like an agent's `ayme call`: a Tab runs one at a time, so it waits for the Run under way there, and a call waits for it.
- Hovering or selecting a Page Object highlights it on the Session's page.
- Closing the window leaves the Session as it was. When the Session ends, the window says so; start a new one and run `ayme inspect` again.
- `-s=<name>` prints the address of the Session of that name, as for the other commands. With `--json`, the address is the answer's `data.address`.
- The address opens any number of windows, and a reloaded one connects again, until the Session ends. A page of another site cannot connect to it without the Session's token.

### In your Agent App's chat: `ayme mcp`

An Agent App that shows MCP Apps, such as Cursor, Claude Desktop or T3 Code, shows the same Inspector in its chat. Register `ayme mcp` in your project's MCP configuration, such as `.mcp.json` for Claude Code, and run it [as the other commands](connect-an-agent.md#connect-ayme-and-the-browser-automation-to-one-browser):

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

Then ask the agent to show you the Inspector. It calls `ayme_inspect`, and the Agent App shows the Inspector of the Session under that call, about 600 pixels high, with a fullscreen button where the Agent App offers fullscreen.

- `ayme_inspect` is the only tool `ayme mcp` offers, and it reads nothing from the page and acts on nothing. The agent reaches your Page Object Tools through `ayme page-objects`, `ayme tools` and `ayme call`.
- The Inspector in the chat works as the window of `ayme inspect`: the same lenses and Tab, and a tool you run from it is a Run by you from the Inspector.
- `ayme mcp` can start before any Session: each call of `ayme_inspect` looks for the Session then. With none open, the call and the Inspector in the chat say how to start one; start it, and ask for the Inspector again.
- `-s=<name>` in the registration's `args`, or `AYME_SESSION` in its `env`, picks the Session of that name.
- When the Session ends, the Inspector in the chat says so and connects no more. Start a Session and ask for the Inspector again.
- The page the Agent App shows holds the key to the Session's Inspector, so whoever can read that page can use the Inspector until the Session ends. An Agent App that lets its model read MCP resources, or records them in a trace, gives the agent that key, and an agent that can also open local network connections could then run your Page Object Tools as Runs listed as run by you from the Inspector.
- An Agent App that does not show MCP Apps gets only a sentence from `ayme_inspect`. Run `ayme inspect` for a window.

## The three lenses

The navigator has three lenses:

- **Page**: the Page Objects on the page, as a tree under the page itself, with the registered Page Objects in alphabetical order. A registered Page Object with nothing of it on the page is left out, such as one whose `present` checks another URL. Inside a registered Page Object, only what is not on the page is marked: it shows muted and says "Not present" when you point at it, and you can still select it.
- **Model**: every Page Object Model the page knows, those with a Page Object on the page first, then the rest muted, each in alphabetical order. A model's detail lists its Page Objects on the page, its actions and its declared [Page Object Children](ayme-page-objects.md#aymechild), each child with its description and its state on the page, such as `3 matches`.
- **Tools**: the Page Object Tools of the page. A Page Object Tool that cannot run now shows dimmed, with its reason under its name; Run stays enabled, so you can check the refusal. A tool marked [destructive](../reference/ayme.md#destructive-actions) shows a Destructive mark beside its name on its page, and so does its action in the Model lens; Run runs it like any other.

Search covers every lens, and finds what each one shows.

Selecting anything opens its detail. In a Page Object's title, such as `ListPage.items[0]: ListItem`, and a Page Object Tool's, such as `ListItem.archive`, the class name opens its model. A tool's page also shows what the model sees of it: the definitions and schemas an agent gets.

## Running tools

Every detail runs its tools through the same run card. For a Page Object Tool on several components, you pick the instance first:

![The run card for ListItem.rename: the instance picker, a text field, Run, and the last result, Succeeded](../images/inspector-run-card.png)

**Runs** lists every Run on the page, whoever started it: you from the Inspector or an agent. Each Run shows:

- its Interactions, such as clicks and fills, before the result;
- each Interaction's target by the Page Object member whose locator it used, as it was when the Run acted, such as `ListPage.items[1].nameButton`, otherwise by the locator itself. Hover a member to highlight its element. For an element of a collection, that is the element the call acted on, wherever the Run moved it, while it is still in the document the call acted in;
- its other arguments, and its result, which you can expand and copy;
- the Runs it started, underneath it, each with its own Interactions.

## What it never changes

The Inspector reads the page for its live view apart from the agents' calls, so an agent gets the same answers with the Inspector open or closed.
