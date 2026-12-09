# Inspector

How to turn on the Inspector, the in-page panel that shows your Page Objects, the page state and the tools, and lets you run them by hand.

## Turn it on

Install `@ayme-dev/inspector` beside `@ayme-dev/ayme`, which declares it as an optional peer dependency:

```sh
npm install -D @ayme-dev/inspector
```

Then pass `inspector: true` where ayme starts: `useAyme` or `AymeProvider` in Vue, `AymeProvider` in React, `useAyme` in Svelte, `provideAyme` in Angular, or `createAyme`. Most apps turn it on in development only, with their framework's [development flag](#the-development-flag-per-framework):

```ts
useAyme({ inspector: import.meta.env.DEV });
```

- The option is off unless set, and there is no production guard: you decide when it is on.
- While it is on, the runtime loads the Inspector when it starts in the browser, mounts it, and unmounts it when it stops. Server rendering loads nothing.
- With the option off, the page requests no Inspector code.
- If the package cannot be loaded, the error names `@ayme-dev/inspector`.
- The Inspector reaches Page Objects constructed before it loaded.
- It works whether WebMCP publication is on or off.
- It turns the page's [Peeks](../reference/ayme.md#aymepeek) on. You run them in the Inspector, and your app's code can through `ayme.tools`; ayme gives them to no agent.

### The development flag per framework

| Framework                | Development flag                                            | Setup                                                                                                                                                                |
| ------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vite: React, Vue, Svelte | `import.meta.env.DEV`                                       | [React](../frameworks/react.md#start-ayme-at-the-root), [Vue](../frameworks/vue.md#start-ayme-at-the-root), [Svelte](../frameworks/svelte.md#start-ayme-at-the-root) |
| Angular                  | `isDevMode()` from `@angular/core`                          | [Angular](../frameworks/angular.md#start-ayme-in-the-application-config)                                                                                             |
| SvelteKit                | `dev` from `$app/environment`, or `$app/env` on SvelteKit 3 | [Svelte](../frameworks/svelte.md#start-ayme-at-the-root)                                                                                                             |
| Next.js                  | `process.env.NODE_ENV === "development"`                    | [React: Server rendering](../frameworks/react.md#server-rendering)                                                                                                   |
| Nuxt                     | `import.meta.dev`                                           | [Vue: Server rendering](../frameworks/vue.md#server-rendering)                                                                                                       |

With Vite, a development build you serve without a dev server, such as static files, comes from `NODE_ENV=development vite build`. `vite build --mode development` alone still builds with `NODE_ENV=production`, so `import.meta.env.DEV` is `false` and the Inspector stays off.

## In a window of its own

For a page that ships ayme, the Inspector is the panel in the page. A window of its own shows a [Session](connect-an-agent.md)'s Inspector.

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
- Hovering or selecting a Page Object highlights it on the Session's page. There is no picking: a Session's tools take no element ref.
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

## Demo mode

To show people what an agent does, pass `inspector: { demo: true }`:

```ts
useAyme({ inspector: { demo: true } });
```

It pauses briefly before each action, though not before `scrollIntoViewIfNeeded`, and shows a cue where each click lands. It applies to every call while it is on, whether it comes from the panel, an agent or WebMCP. `inspector: true` turns the Inspector on without it, so calls run at full speed; Runs records them either way.

## The three lenses

The navigator has three lenses:

- **Page**: the Page Objects on the page, as a tree under the page itself. Only what is not on the page is marked: it shows muted and says "Not present" when you point at it, and you can still select it. While [WebMCP](publish-tools.md) is on, the button beside search switches the tree to **Page Structure**: the Structural Page State an agent receives, each node tagged with the Page Object Child it maps to, and an element of a Locator collection by its index, such as `filterChips[1]`. The panel remembers which of the two trees you left. Selecting a Page Object's root element there shows the Page Object, with the element folded under it.
- **Model**: the Page Object Models the page knows. A model's detail lists its Page Objects on the page, its actions and its declared [Page Object Children](ayme-page-objects.md#aymechild), each child with its description and its state on the page, such as `3 matches`.
- **Tools**: in the panel in the page, every tool of the page, grouped as Page Object Tools, with `page_objects` first, then Peek Tools, Custom Tools and Browser Tools, which start with `snapshot` and end with `goal`. On a Session, the Page Object Tools alone, since a Session offers no other tool. A Page Object Tool that cannot run now shows dimmed, with its reason under its name; Run stays enabled, so you can check the refusal. A tool marked [destructive](../reference/ayme.md#destructive-actions) shows a Destructive mark beside its name on its page, and so does its action in the Model lens; Run runs it like any other. Peek Tools lists the page's [Peeks](../reference/ayme.md#aymepeek). While WebMCP is off, the Custom Tools and the Browser Tools, `snapshot` and `goal` among them, are left out, since only agents that reach the page through WebMCP call them.

Search covers every lens, and finds what each one shows: refs only while the Page lens shows the Page Structure.

Selecting anything opens its detail. In a Page Object's title, such as `ListPage.items[0]: ListItem`, and a Page Object Tool's, such as `ListItem.archive`, the class name opens its model. A tool's page and a structure node's detail also show what the model sees of them: the definitions, page state and schemas an agent gets.

## Running tools

Every detail runs its tools through the same run card. For a Page Object Tool on several components, you pick the instance first:

![The run card for ListItem.rename: the instance picker, a text field, Run, and the last result, Succeeded](../images/inspector-run-card.png)

**Runs** lists every Run on the page, whoever started it: you from the panel, an agent, or the app. Each Run shows:

- for a single Browser Tool input: its action, target and value together;
- for Custom and multi-input tools: their Interactions, such as clicks and fills, before the result;
- each target by its Page Object member when registered, including an element of a Locator collection by its index, such as `filterChips[1]`. Otherwise it shows the target's accessible role and name or direct text, with a containing Page Object as context when known;
- its other arguments, and its result, which you can expand and copy;
- the Runs it started, underneath it. A goal Run shows the Runs its steps executed, and a Custom Tool the Runs it started, each with its own Interactions.

Captured target names stay readable after the element disappears or the page reloads.

## The panel

The panel floats, docks to the left, right or bottom of the page, or collapses to the ayme logo. It remembers its layout, sizes, positions, theme and the Page lens's tree per site. Within a tab, a reload brings back the open lens, the selection, the Runs region and the newest 50 runs. A selected structure node goes back to the page, because its ref can name another element after a reload. Its theme follows the system until you change it. While docked, it pads the page's root on that side so the panel sits beside the page.

The pill after the panel's title, WebMCP, says by its dot whether the page publishes its tools through [WebMCP](publish-tools.md): grey while publication is off or stopped, green while it is on or published, amber when the browser has no WebMCP, and red when publication failed. Open it for why, and for the option that turns it on.

A Session's Inspector, in a window or in a chat, has no pill: no agent reaches a Session through WebMCP.

It paints above the page's own UI; only the browser's top layer, such as modal dialogs, popovers and fullscreen, covers it. Outside the panel and the collapsed logo, the page keeps its pointer. When an agent's pointer action targets something under the panel, the action passes through it.

## What it never changes

The Inspector keeps its view live without recording anything an agent would see, so it never changes the page state, the Change Records or the interaction history an agent gets.

It lives in a closed Shadow Root on an `<ayme-inspector>` element at the end of the body. Its styles stay inside it, and no locator on the page, Playwright's or ayme's, sees inside it, so a Page Object member never matches the Inspector's own text. The page state capture leaves the Inspector out. It bundles its own React, so a host app of any framework or React version never shares it.
