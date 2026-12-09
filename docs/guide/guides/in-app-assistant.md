# Build an in-app assistant

How to give the assistant inside your app, such as an onboarding helper, your Page Object Actions and the page state as its tools.

## Your Page Objects are its tools

An assistant in your app needs two things: actions it can take on the page, and a way to see what the page shows. Your Page Object Models already provide the first, and ayme provides the second. The assistant works on the same page the user is looking at, so the user watches it act. The `#pom/*` import below is the alias that [The `ayme` folder](ayme-folder.md#set-the-folder-up-for-page-objects) sets up.

```tsx
// OnboardingAssistant.tsx
import { useAyme, usePageObject } from "@ayme-dev/react";
import { ProjectsPage } from "#pom/ProjectsPage"; // the model from the quickstart

export function OnboardingAssistant() {
  const { ayme } = useAyme();
  const projects = usePageObject(ProjectsPage);

  async function createProject(name: string) {
    await projects.createProject(name);
  }

  async function getPageState() {
    const { structure } = await ayme.tools.run("snapshot", {});
    return structure;
  }

  // Hand createProject and getPageState to your assistant framework as tools.
}
```

- `usePageObject` returns the same `ProjectsPage` instance the rest of your app uses, so the assistant's actions go through the page's own `Page`. Vue and Svelte use the same names, and Angular uses `injectAyme` and `injectPageObject`.
- `snapshot` returns the Structural Page State, the same view of the page an agent in the browser gets through WebMCP; [Page state](page-state.md) describes it.

## Hand it every tool

To give the assistant every tool it may use instead of picking a few, read them from `ayme.tools`, and leave out the Peek Tools. A Peek shows you app state in the Inspector while you develop, and ayme sends it to no agent; [What a Peek exposes](../reference/ayme.md#what-a-peek-exposes) says why.

```ts
// The tools the assistant may use now. Call it again for each model turn:
// the list changes with the page.
const assistantTools = () =>
  ayme.tools
    .list()
    .filter(({ available, group }) => available && group !== "peek");
// each has name, agentDescription and inputSchema

// Call this when the assistant's model picks a tool, with the input it chose:
async function runTool(name: string, input: object) {
  if (!assistantTools().some((tool) => tool.name === name))
    throw new Error(`${name} is not one of the assistant's tools now.`);
  return ayme.tools.run(name, input);
}
```

The list holds `snapshot`, `page_objects`, your Page Object Tools, the Browser Tools and your [Custom Tools](custom-tools.md). It also holds `goal` when the Goal Loop is configured, and the Peek Tools while the Inspector is on, which `assistantTools` leaves out. The entry for the quickstart's `createProject` reads:

```ts
{
  name: "ProjectsPage.createProject",
  className: "ProjectsPage",
  inputSchema: { … }, // JSON Schema, as most assistant frameworks expect
  group: "pageObject",
  available: true,
}
```

- Give the assistant `name`, `inputSchema`, and `agentDescription` when the tool has one. `agentDescription` is the text ayme gives coding agents.
- `createProject` has no description and returns no Page Object, so it has no `agentDescription`. If your framework requires a description, use the tool's name.
- An action that returns another Page Object gets one that names it. `ProjectsPage.openNewProjectDialog` from [Page Object Models](ayme-page-objects.md) has `agentDescription: "Shows NewProjectDialog."` and `returnPoms: ["NewProjectDialog"]`.
- To write your own wording, read `authorDescription`, which holds what the author wrote, and `returnPoms`.
- A tool whose action cannot run now has `available: false`, and a `reason` when there is one. `assistantTools` leaves those out, and `runTool` refuses them. A tool can still become unavailable between the check and the Run, so handle a refusal from `ayme.tools.run` too. An assistant that shows its tools can show the reason instead.
- `ayme.tools.subscribe(listener)` tells you when the list changes, such as when a Page Object appears or a tool becomes available.

A Custom Tool that highlights an element suits an assistant well: it can point at things before it acts on them.

## Let Jev do the steps

For a request such as "create a project called Launch plan", the assistant can hand the whole task to the Goal Loop instead of choosing every step:

```ts
const handover = await ayme.tools.run("goal", {
  goal: "create a project called Launch plan",
  maxSteps: 8,
});
```

Jev picks one action per step until the goal is met, and the Handover says what it did and what is left. [Goals with Jev](goals-with-jev.md) sets up the Decision Endpoint it needs.
