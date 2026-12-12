import type { ListedTool, PageObjectCodeFailure } from "../../session/domain";

/** What the Node Host says of the Page Object Code that threw on a listing's
 * page: ayme's block of it and the failures behind it, each absent while
 * none threw, or from an ayme too old to give it. */
type NodeHostThrew = {
  readonly pageObjectCodeThrew?: string;
  readonly pageObjectCodeFailures?: readonly PageObjectCodeFailure[];
};

/** `host`'s account of the Page Object Code that threw, as a listing
 * carries it: only what the Host gave. */
export const listedPageObjectCode = ({
  pageObjectCodeThrew,
  pageObjectCodeFailures,
}: NodeHostThrew): NodeHostThrew => ({
  ...(pageObjectCodeThrew === undefined ? {} : { pageObjectCodeThrew }),
  ...(pageObjectCodeFailures === undefined ? {} : { pageObjectCodeFailures }),
});

/** A tool as the Node Host of the project's `@ayme-dev/ayme` lists it. */
export type NodeHostTool = {
  readonly name: string;
  /** Where it comes from: `pageObject` for a Page Object Tool. */
  readonly group: string;
  /** What an agent reads of it, which a listing shows. */
  readonly agentDescription?: string;
  readonly inputSchema: unknown;
  readonly available: boolean;
  readonly reason?: string;
  readonly destructive?: true;
};

/** The Page Object Tools among the Node Host's tools, as a listing shows
 * them. A Session offers no other tools. */
export const listedTools = (tools: readonly NodeHostTool[]): ListedTool[] =>
  tools
    .filter(({ group }) => group === "pageObject")
    .map(
      ({
        name,
        agentDescription,
        inputSchema,
        available,
        reason,
        destructive,
      }) => ({
        name,
        ...(agentDescription === undefined
          ? {}
          : { description: agentDescription }),
        parameters: inputSchema,
        available,
        ...(reason === undefined ? {} : { reason }),
        ...(destructive ? { destructive } : {}),
      })
    );
