// The Inspector contract (ADR-0049) of a Node Host's session, over the
// stores of the Page it drives: what a Session serves to its Inspector
// window, one contract per Tab.
import { selectorForRef } from "@ayme-dev/core/structural-observation";

import { inPage } from "../in-page";
import { renderPomDefinitions } from "../page-objects/domain";
import { getPomDefinitionsOf } from "../page-objects/infrastructure";
import { existingPageState } from "../page-state/infrastructure";
import { callers, type ToolInfo } from "../shared";
import {
  createInspectorContract,
  type InspectorSession,
} from "./inspectorContract";
import {
  inspectorChannelPort,
  type InspectorPort,
} from "./inspectorChannelPort";
import { createHighlights } from "./inspectorHighlights";
import {
  lookAtInspectorStateOf,
  recordedPageStateOf,
  registeredPageObjects,
  registeredPomDefinitions,
} from "./pageInspectorLook";
import { nodeHostTargets } from "./playwrightRuntime";
import { pageObjectCallerOf } from "./session";

const nothing = () => () => {};

/** `ayme` with its Page Object Tools alone, which a Run of the Caller it
 * names reaches through the Page Object Caller, as a Session's commands
 * do: a Session offers no other tool. */
function pageObjectToolsOf(ayme: InspectorSession): InspectorSession {
  // Kept until the list changes, since the contract's revision reads the
  // list's identity.
  let all: readonly ToolInfo[] | undefined;
  let pageObjectTools: readonly ToolInfo[] = [];
  return {
    ...ayme,
    tools: {
      ...ayme.tools,
      list: () => {
        const now = ayme.tools.list();
        if (now !== all) {
          all = now;
          pageObjectTools = now.filter(({ group }) => group === "pageObject");
        }
        return pageObjectTools;
      },
      run: ((name: string, input: unknown, options?: { by?: string }) =>
        pageObjectCallerOf(ayme, options?.by ?? callers.inspector).run(
          name,
          input
        )) as InspectorSession["tools"]["run"],
    },
  };
}

/**
 * The Inspector contract of the Node Host `ayme`, as plain data for a
 * window outside its page: the same contract as the page's own runtime
 * serves, read from the Page the Host drives, with its Page Object Tools
 * alone. A Node Host has no Demo Mode and no picking: none of its Page Object Tools takes a Structural
 * Ref, so a pick answers at once with none. Stopping the last subscription
 * ends the highlights the windows asked for.
 */
export function inspectorPortOf(ayme: InspectorSession): InspectorPort {
  const target = nodeHostTargets.get(ayme.tools);
  if (!target) throw new Error("This is not a Node Host's session.");
  const page = target.rawPage();
  const session = pageObjectToolsOf(ayme);
  return inspectorChannelPort(
    createInspectorContract({
      started: () => session,
      subscribeToStarted: nothing,
      highlights: createHighlights((ref) => page.locator(selectorForRef(ref))),
      registry: {
        pageObjects: () => registeredPageObjects(target.registry()),
        pomDefinitions: () => registeredPomDefinitions(target.registry()),
        subscribe: (listener) =>
          target.registry().subscribeToRegisteredPoms(listener),
      },
      look: () =>
        lookAtInspectorStateOf({
          look: () => target.pageState().look(),
          registry: target.registry(),
          // Only a page's own runtime reads its Custom Tools' targets.
          elementToolTargets: async () => new Map(),
          controls: (refs) => inPage(page).controls(refs),
        }),
      recordedPageState: async () =>
        recordedPageStateOf(existingPageState(page)?.session.latestCapture()),
      demo: () => {},
      pomDefinitionText: (names) =>
        renderPomDefinitions(
          getPomDefinitionsOf(target.registry(), ...names).definitions
        ),
      pick: async () => undefined,
    })
  );
}
