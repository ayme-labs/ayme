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
 * `ayme.tools`: its live tool list, and the Browser Tools and snapshot. A
 * run through here is the app's. The e2e
 * tests take their expected values from here or from the agent, never from
 * the panel.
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

  /** Runs a tool as the app, and returns its result. */
  run(name: string, input: object = {}): Promise<unknown> {
    return this.page.evaluate(
      ([name, input]) => window.fixtureAyme!.tools.run(name, input as never),
      [name, input] as const
    );
  }

  /** The page state snapshot gives. */
  async structure(): Promise<string> {
    return ((await this.run("snapshot")) as { structure: string }).structure;
  }

  /**
   * The ref snapshot gives the node on this structure line, such as
   * `button "Add item"`.
   */
  async ref(line: string): Promise<string> {
    const structure = await this.structure();
    // The line is text, not a pattern: a name may hold "(" or "?".
    const literal = line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const ref = structure.match(new RegExp(`(e\\d+) ${literal}`))?.[1];
    if (!ref) throw new Error(`No ${line} in:\n${structure}`);
    return ref;
  }

  /**
   * The Page Object id snapshot gives the Page Object Root of this class,
   * such as `Navigator`, whether the root is marked with the class alone or
   * lists it among several.
   */
  async id(className: string): Promise<string> {
    const structure = await this.structure();
    const id =
      structure.match(new RegExp(`e\\d+ ${className} (po\\d+)`))?.[1] ??
      // On a root of several classes, `id` lists the ids in the order `pom`
      // lists the classes.
      [...structure.matchAll(/\/pom: (\[[^\]]*\])\s+- \/id: (\[[^\]]*\])/g)]
        .map(([, classes, ids]) => {
          const at = (JSON.parse(classes!) as string[]).indexOf(className);
          return at >= 0 ? (JSON.parse(ids!) as string[])[at] : undefined;
        })
        .find((found) => found !== undefined);
    if (!id) throw new Error(`No ${className} in:\n${structure}`);
    return id;
  }

  /** The Page Object definitions snapshot returns for these models. */
  async pomDefinitions(...names: string[]): Promise<string> {
    const { pomDefinitions } = (await this.run("snapshot", { names })) as {
      pomDefinitions: string;
    };
    return pomDefinitions;
  }
}
