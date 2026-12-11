# Build an in-app assistant

How to start ayme in your app and give the assistant inside it, such as an onboarding helper, your Page Object Actions and the Page Objects on the page as its tools.

## Start ayme

Create the runtime with `createAyme` and start it yourself:

```ts
import { createAyme } from "@ayme-dev/ayme";

const ayme = createAyme();
const stop = ayme.start();
```

One runtime owns the current document at a time. `start()` returns the function that stops it. The [`@ayme-dev/ayme` reference](../reference/ayme.md) lists every option.

## Register Page Objects

A Page Object's tools are listed while its class is registered and the Page Object is present, as [`@ayme`](ayme-page-objects.md#ayme) describes. Register pages at app setup, in the `pageObjects` option of `createAyme`. A page states its own presence from the URL, so it can be listed once with all the others. Its tools then come and go with the browser's location. The classes stay registered for the runtime's lifetime.

```ts
const ayme = createAyme({ pageObjects: [ProjectsPage, SettingsPage] });
const stop = ayme.start();
```

A Page Object Child needs no registration of its own: it is reached through the registered Page Object.

A registration counts, so a class registered twice stays registered until both registrations are gone.

## Your Page Objects are its tools

An assistant in your app needs two things: actions it can take on the page, and a way to see what the page shows. Your Page Object Models already provide the first, and ayme provides the second. The assistant works on the same page the user is looking at, so the user watches it act. The `#pom/*` import below is the alias that [The `ayme` folder](ayme-folder.md#set-the-folder-up-for-page-objects) sets up.

```ts
// onboardingAssistant.ts
import type { Ayme } from "@ayme-dev/ayme";
import { ProjectsPage } from "#pom/ProjectsPage";

export function onboardingAssistant(ayme: Ayme) {
  const projects = ayme.pom.get(ProjectsPage);

  async function createProject(name: string) {
    await projects.createProject(name);
  }

  async function getPageObjects() {
    return ayme.tools.run("page_objects", {});
  }

  // Hand createProject and getPageObjects to your assistant framework as tools.
}
```

- `ayme.pom.get` returns the same `ProjectsPage` instance the rest of your app uses, so the assistant's actions go through the page's own `Page`.
- `page_objects` returns the [Page Objects on the page as a tree](page-state.md#page-object-ids), the same view a coding agent gets from `ayme page-objects`.

## Hand it every tool

To give the assistant every tool it may use instead of picking a few, read them from `ayme.tools`.

```ts
// The tools the assistant may use now. Call it again for each model turn:
// the list changes with the page.
const assistantTools = () =>
  ayme.tools.list().filter(({ available }) => available);
// each has name, agentDescription and inputSchema

// Call this when the assistant's model picks a tool, with the input it chose:
async function runTool(name: string, input: object) {
  if (!assistantTools().some((tool) => tool.name === name))
    throw new Error(`${name} is not one of the assistant's tools now.`);
  return ayme.tools.run(name, input);
}
```

The list holds `page_objects` and your Page Object Tools. The entry for `ProjectsPage.createProject` reads:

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
