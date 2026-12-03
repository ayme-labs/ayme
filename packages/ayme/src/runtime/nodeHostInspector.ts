// The Inspector contract (ADR-0049) of a Node Host's session, over the
// stores of the Page it drives: what a Session serves to its Inspector
// window, one contract per Tab.
import { selectorForRef } from "@ayme-dev/core/structural-observation";
import { inPage } from "../in-page";

import { renderPomDefinitions } from "../page-objects/domain";
import { getPomDefinitionsOf } from "../page-objects/infrastructure";
import { runLogOf } from "../runs/application";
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
  registeredPageObjects,
  registeredPomDefinitions,
} from "./pageInspectorLook";
import { pageWebMcpToolsOf, type PageWebMcpTools } from "./nodeHostWebMcp";
import { nodeHostTargets } from "./playwrightRuntime";
import { pageObjectCallerOf } from "./session";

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
 * `session` with the page's own WebMCP tools listed after its Page Object
 * Tools and run on the page. A name both have is the Page Object Tool's,
 * since a Session's commands reach only that one (ADR-0074).
 */
function withPageWebMcpTools(
  session: InspectorSession,
  webMcp: PageWebMcpTools
): InspectorSession {
  let own: readonly ToolInfo[] | undefined;
  let external: readonly ToolInfo[] | undefined;
  let all: readonly ToolInfo[] = [];
  let externalNames = new Set<string>();
  const list = () => {
    const ownNow = session.tools.list();
    const externalNow = webMcp.list();
    if (ownNow !== own || externalNow !== external) {
      own = ownNow;
      external = externalNow;
      const ownNames = new Set(ownNow.map(({ name }) => name));
      const added = externalNow.filter(({ name }) => !ownNames.has(name));
      externalNames = new Set(added.map(({ name }) => name));
      all = [...ownNow, ...added];
    }
    return all;
  };
  return {
    ...session,
    tools: {
      ...session.tools,
      list,
      subscribe(listener) {
        const stops = [
          session.tools.subscribe(listener),
          webMcp.subscribe(() => listener(list())),
        ];
        return () => stops.forEach((stop) => stop());
      },
      run: ((name: string, input: unknown, options?: { by?: string }) => {
        list();
        return externalNames.has(name)
          ? webMcp.run(name, input, options?.by ?? callers.inspector)
          : (
              session.tools.run as (
                name: string,
                input: unknown,
                options?: { by?: string }
              ) => Promise<unknown>
            )(name, input, options);
      }) as InspectorSession["tools"]["run"],
    },
  };
}

/**
 * The Inspector contract of the Node Host `ayme`, as plain data for a
 * window outside its page: read from the Page the Host drives, with its
 * Page Object Tools and the page's own WebMCP tools. Stopping the last
 * subscription ends the highlights the windows asked for.
 */
export function inspectorPortOf(ayme: InspectorSession): InspectorPort {
  const target = nodeHostTargets.get(ayme.tools);
  if (!target) throw new Error("This is not a Node Host's session.");
  const page = target.page;
  const session = withPageWebMcpTools(
    pageObjectToolsOf(ayme),
    pageWebMcpToolsOf(page, runLogOf(page))
  );
  return inspectorChannelPort(
    createInspectorContract({
      session,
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
        }),
      keyedRefs: (keys) => inPage(page).keyedRefs(keys),
      pomDefinitionText: (names) =>
        renderPomDefinitions(
          getPomDefinitionsOf(target.registry(), ...names).definitions
        ),
    })
  );
}
