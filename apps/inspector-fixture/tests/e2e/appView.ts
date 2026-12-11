import type { JsonValue } from "e2e";

import type { LiveTool, LoggedRun } from "../appView";
import type { Tab } from "./tab";

// The e2e counterpart of `../appView.ts`.

export type { LiveTool, LoggedRun };

/**
 * The fixture page's own runtime, read and run as the app does through
 * `ayme.tools`. Tests take their expected values from here. A run through
 * this helper is the app's, or of the Caller it names.
 */
export class AppView {
  constructor(private readonly page: Tab) {}

  /** Every live tool, in the runtime's order. */
  async tools(): Promise<LiveTool[]> {
    await this.page.front();
    // e2e's `evaluate` hands back JSON values only, so the page sends JSON.
    return JSON.parse(
      await this.page.browser.evaluate(() =>
        JSON.stringify(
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
        )
      )
    ) as LiveTool[];
  }

  /** Runs a tool as the app, or as the Caller `by`, and returns its result. */
  async run(
    name: string,
    input: { [key: string]: JsonValue } = {},
    { by }: { by?: string } = {}
  ): Promise<unknown> {
    await this.page.front();
    return JSON.parse(
      await this.page.browser.evaluate(
        async ({ name, input, by }) =>
          JSON.stringify(
            (await window.fixtureAyme!.tools.run(
              name,
              input as never,
              by === null ? undefined : { by }
            )) ?? null
          ),
        // e2e hands the page JSON values only, so no Caller is null.
        { name, input, by: by ?? null }
      )
    ) as unknown;
  }

  /** The error a call of a tool that fails gets as the app runs it, with its name. */
  async failure(
    name: string,
    input: { [key: string]: JsonValue } = {}
  ): Promise<string> {
    await this.page.front();
    const failure = await this.page.browser.evaluate(
      ({ name, input }) =>
        window.fixtureAyme!.tools.run(name, input as never).then(
          () => null,
          (error: Error) => String(error)
        ),
      { name, input }
    );
    if (failure === null)
      throw new Error(`${name} succeeded; it was expected to fail.`);
    return failure;
  }

  /** The error the app gets when the runtime refuses to run a tool, as text. */
  async refusal(
    name: string,
    input: { [key: string]: JsonValue } = {}
  ): Promise<string> {
    await this.page.front();
    const refusal = await this.page.browser.evaluate(
      ({ name, input }) =>
        window.fixtureAyme!.tools.run(name, input as never).then(
          () => null,
          (error: Error) => String(error)
        ),
      { name, input }
    );
    if (refusal === null)
      throw new Error(`${name} ran; it was expected to be refused.`);
    return refusal;
  }

  /** The page's top-level Runs, oldest first, as its Run log has them. */
  async runs(): Promise<LoggedRun[]> {
    await this.page.front();
    return JSON.parse(
      await this.page.browser.evaluate(() =>
        JSON.stringify(
          window
            .fixtureAyme!.runs.list()
            .filter((run) => run.parent === undefined)
            .map(({ tool, input, result }) => ({ tool, input, result }))
        )
      )
    ) as LoggedRun[];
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
  async pomDefinitions(...names: string[]): Promise<string> {
    await this.page.front();
    return this.page.browser.evaluate(
      async ({ names }) => {
        const slot = (globalThis as Record<symbol, unknown>)[
          Symbol.for("ayme.inspectorContract")
        ] as {
          contract: {
            pomDefinitionText(request: { names: string[] }): Promise<string>;
          };
        };
        return slot.contract.pomDefinitionText({ names });
      },
      { names }
    );
  }
}
