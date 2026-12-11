import type { Page } from "@playwright/test";

/** A tool of the page's runtime, as its live tool list gives it. */
export type LiveTool = {
  name: string;
  /** The text an agent reads, if the tool says anything beyond its name. */
  agentDescription?: string;
  inputSchema: unknown;
  destructive?: true;
  /** Its group in the Tools lens, such as `pageObject` or `custom`. */
  group: string;
  /** Whether a call can run it now; when not, `reason` says why. */
  available: boolean;
  reason?: string;
};

/** A Run as the page's Run log has it. */
export type LoggedRun = {
  tool: string;
  input?: unknown;
  result?: unknown;
};

/**
 * The fixture page's own runtime, read and run as the app does through
 * `ayme.tools`: its live tool list and its tools. A run through here is the
 * app's, or of the Caller it names. The e2e tests take their expected values
 * from here, never from the panel.
 */
export class AppView {
  constructor(private readonly page: Page) {}

  /** Every live tool, in the runtime's order. */
  tools(): Promise<LiveTool[]> {
    return this.page.evaluate(() =>
      window
        .fixtureAyme!.tools.list()
        .map(
          ({
            name,
            agentDescription,
            inputSchema,
            destructive,
            group,
            available,
            reason,
          }) => ({
            name,
            agentDescription,
            inputSchema,
            destructive,
            group,
            available,
            reason,
          })
        )
    );
  }

  /** The error the app gets when the runtime refuses to run a tool, as text. */
  refusal(name: string, input: object = {}): Promise<string> {
    return this.page.evaluate(
      ([name, input]) =>
        window.fixtureAyme!.tools.run(name, input as never).then(
          () => {
            throw new Error(`${name} ran; it was expected to be refused.`);
          },
          (error: Error) => String(error)
        ),
      [name, input] as const
    );
  }

  /** The page's top-level Runs, oldest first, as its Run log has them. */
  runs(): Promise<LoggedRun[]> {
    return this.page.evaluate(() =>
      window
        .fixtureAyme!.runs.list()
        .filter((run) => run.parent === undefined)
        .map(({ tool, input, result }) => ({ tool, input, result }))
    );
  }

  /** Runs a tool as the app, or as the Caller `by`, and returns its result. */
  run(
    name: string,
    input: object = {},
    { by }: { by?: string } = {}
  ): Promise<unknown> {
    return this.page.evaluate(
      ([name, input, by]) =>
        window.fixtureAyme!.tools.run(
          name,
          input as never,
          by === undefined ? undefined : { by }
        ),
      [name, input, by] as const
    );
  }

  /** The error a call of a tool that fails gets as the app runs it, with its name. */
  failure(name: string, input: object = {}): Promise<string> {
    return this.page.evaluate(
      ([name, input]) =>
        window.fixtureAyme!.tools.run(name, input as never).then(
          () => {
            throw new Error(`${name} succeeded; it was expected to fail.`);
          },
          (error: Error) => String(error)
        ),
      [name, input] as const
    );
  }

  /**
   * The Page Object id page_objects gives the first Page Object of this
   * class, such as `Navigator`.
   */
  async id(className: string): Promise<string> {
    const tree = (await this.run("page_objects")) as string;
    // The class name is text, not a pattern: it may hold "$".
    const literal = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const id = tree.match(new RegExp(`(?:^|\\s)${literal} (po\\d+)`))?.[1];
    if (!id) throw new Error(`No ${className} in:\n${tree}`);
    return id;
  }

  /**
   * The Page Object definitions the runtime's Inspector contract gives for
   * these models, or for every model it describes when none is named.
   */
  pomDefinitions(...names: string[]): Promise<string> {
    return this.page.evaluate(async (names) => {
      const slot = (globalThis as Record<symbol, unknown>)[
        Symbol.for("ayme.inspectorContract")
      ] as {
        contract: {
          pomDefinitionText(request: { names: string[] }): Promise<string>;
        };
      };
      return slot.contract.pomDefinitionText({ names });
    }, names);
  }
}
