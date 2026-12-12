/** Test support: the started session's tools as a Session's agent calls them. */
import { getStartedAyme, pageObjectCallerOf } from "../src/runtime";

/** The Caller an agent's calls name here. */
const agentCaller = "agent";

/**
 * The started session's tools as an agent reaches them through a Session:
 * `page_objects` as the Session's listing reads it, a Page Object Tool
 * through the Session's door, and the available tools as its list shows.
 */
export function agentTools() {
  const ayme = getStartedAyme();
  if (!ayme) throw new Error("No session is started.");
  const caller = pageObjectCallerOf(ayme, agentCaller);
  return {
    /** The names of the available tools, in the session's order. */
    names: () =>
      ayme.tools
        .list()
        .flatMap(({ name, available }) => (available ? [name] : [])),
    /** Call a tool as the agent. */
    call: async (name: string, input: unknown): Promise<unknown> =>
      name === "page_objects"
        ? (await caller.listing()).pageObjectTree
        : caller.run(name, input),
  };
}
