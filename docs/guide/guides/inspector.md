# ayme inspect

How to open the Inspector, which shows a Session's Page Objects and the tools, and lets you run them by hand.

## Open it

A [Session](connect-an-agent.md#sessions)'s Inspector opens in a window of its own or in your Agent App's chat. It comes with `@ayme-dev/cli`, and nothing of it has to be in your app.

### On a Session: `ayme inspect`

With a Session running, `ayme inspect` prints the address of its Inspector. Open that address in any browser:

```sh
npx ayme inspect
```

- It shows the Page Objects and the Page Object Tools of the tab the Session works on, and the [WebMCP tools](#the-three-lenses) its page registers itself, and follows the browser to another tab.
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

## The window

![The Inspector window on its Page lens, with numbered parts: search, the lenses, the navigator, ListPage's detail with its actions and children, and two Runs](../images/inspector-window.png)

1. **Search** finds what every lens lists.
2. **The lenses**: Page, Model and Tools, [below](#the-three-lenses).
3. **The navigator** lists what the lens shows: here the Page lens's tree of the Page Objects on the page. Hovering or selecting a Page Object highlights it on the page.
4. **The detail** of what you selected: here the Page Object `ListPage`, of the model `ListPage`. A Page Object inside another says which one it is **Part of**, and opens it.
5. **Actions**, each with **Run**. The arrow beside an action's name shows its arguments.
6. **Destructive** marks a [destructive](../reference/ayme.md#destructive-actions) action.
7. **Children**: the Page Object's declared [Page Object Children](ayme-page-objects.md#aymechild), each with its state on the page, such as `1 match`, and its description, if its declaration gives one. A child Page Object opens its own detail. Clicking a locator keeps it highlighted on the page and narrows Runs to it, which the Runs scope names; clicking it again lets it go.
8. **Runs**: every Run of the selection, or of the page with **All**, whoever started it. An agent's reads of the Page Object Tree in a row, such as `ayme page-objects` between two `ayme call`s, share one row that says how many there were; click it to see each read. **Clear** empties the list.
9. **A Run**: who started it, `ayme-command` for an `ayme call`, the tool, how long it took, its arguments, the clicks and fills it made, the Runs it started, and its **Result**, which **Copy** copies. Hover the target of a click or fill to highlight its element.
10. **Theme** switches between your system's theme, light and dark.

## The three lenses

- **Page**: the Page Objects on the page, as a tree under the page itself, as in the picture above. Inside a Page Object, what is not on the page shows muted and says "Not present" when you point at it. Where [Page Object Code threw](../reference/errors.md#a-page-object-has-no-tools), the Inspector shows the error `ayme page-objects` prints for it, such as "Error in its getter: …": in red under a child's name in place of its state, after the "Not present" of a Page Object inside a page, and on an action's run card as why it won't run. A page whose own `present` predicate threw is left out of the tree, and so is one whose `root` predicate threw while nothing inside it is on the page, so read its error in `ayme page-objects`.
- **Model**: every Page Object Model the page knows, those with a Page Object on the page first. A model's detail lists its Page Objects on the page, its actions and its declared Page Object Children, each with its state on the page.

  ![The Model lens: the page's models, with ListItem selected, its two Page Objects on the page and its action mark](../images/inspector-model.png)

- **Tools**: the Page Object Tools of the page, and the WebMCP Tools the page registers itself, below. A tool that cannot run now shows dimmed, with its reason under its name; Run stays enabled, so you can check the refusal. A tool's detail shows its run card and, under **What the model sees**, what your agent gets of it.

  ![The Tools lens: the page's Page Object Tools, with ListItem.mark selected, its run card with the instance picker and the state to set, and what the model sees](../images/inspector-tools.png)

  Under **WebMCP Tools** it also lists the tools the page registers itself with WebMCP's `document.modelContext.registerTool`, whether or not the app ships ayme, and follows them as the page registers and drops them. You run one as any other tool. An argument whose schema states a default starts on it, marked **default**, and your Run sends it as shown; one left at **Not set** is left out, so a default that only the tool's own code knows does not show. Its Runs show its input and its answer, or the reason it threw, and a call another agent in the browser makes shows as a Run by **an agent through WebMCP**, from the moment the Inspector first opened on the tab. Your agent's `ayme tools` and `ayme call` reach the Page Object Tools alone. A browser that `ayme open` starts has WebMCP on; one that `ayme attach` joins lists WebMCP Tools only if it was started with `--enable-blink-features=WebMCP`.

## Running tools

Every detail runs its tools through the same run card. For a Page Object Tool on several components, as `ListItem.mark` above, you pick the instance first. While a Page Object Tool runs on the tab, the instances to pick from and the highlights on the page stay as they were; they catch up when its Run ends.

A tab runs one tool at a time, so a tool you run waits for your agent's call under way there, and the other way round. Your agent gets the same answers with the Inspector open or closed.
