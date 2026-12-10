/** Test support: the started session's tools as an agent calls them. */
import { callers, RuntimeStateError } from "../src/shared";
import { getStartedAyme } from "../src/runtime";

/**
 * The started session's tools an agent can call now, without a driver. A
 * call is a `webmcp` Run, as an agent's call through `@ayme-dev/webmcp` is,
 * and fails as that Run does: the package's own tests check which tools it
 * publishes and the `isError` result an agent gets for a failure.
 */
export function agentTools() {
  const ayme = getStartedAyme();
  if (!ayme) throw new Error("No session is started.");
  /** The names of the available tools, in publication order. */
  const names = () =>
    ayme.tools
      .list()
      .flatMap(({ name, available }) => (available ? [name] : []));
  return {
    names,
    /** Call a tool as the agent. */
    call: async (name: string, input: unknown): Promise<unknown> => {
      if (!names().includes(name))
        throw new RuntimeStateError(`Tool ${name} is not published.`);
      return ayme.tools.run(name, input as never, { by: callers.webmcp });
    },
  };
}
