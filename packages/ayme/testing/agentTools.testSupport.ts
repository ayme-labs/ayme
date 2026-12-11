/** Test support: the started session's tools as an agent calls them. */
import { RuntimeStateError } from "../src/shared";
import { getStartedAyme } from "../src/runtime";

/** The Caller an agent's calls name here. */
export const agentCaller = "agent";

/**
 * The started session's tools an agent can call now: the available ones. A
 * call is a Run of the Caller `agent`, and fails as that Run does.
 */
export function agentTools() {
  const ayme = getStartedAyme();
  if (!ayme) throw new Error("No session is started.");
  /** The names of the available tools, in the session's order. */
  const names = () =>
    ayme.tools
      .list()
      .flatMap(({ name, available }) => (available ? [name] : []));
  return {
    names,
    /** Call a tool as the agent. */
    call: async (name: string, input: unknown): Promise<unknown> => {
      if (!names().includes(name))
        throw new RuntimeStateError(`Tool ${name} is not available.`);
      return ayme.tools.run(name, input as never, { by: agentCaller });
    },
  };
}
