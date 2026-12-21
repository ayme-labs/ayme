// The WebMCP tools a page registers itself, read from outside the page for a
// Session's Inspector over the browser's WebMCP domain of the DevTools
// protocol: it lists every tool whenever the page registered it, and tells
// of every call, whoever made it, with its input and its answer. Nothing is
// put into the page.
import type { CDPSession, Page } from "@playwright/test";
import type { RunLog } from "../runs/application";
import type { InspectorSession } from "./inspectorContract";
import { callers, type JsonSchema, type ToolInfo } from "../shared";

/** A tool as the WebMCP domain tells of it. */
type DomainTool = {
  toolId: string;
  name: string;
  description: string;
  inputSchema?: JsonSchema;
  annotations?: { consequential?: boolean };
  frameId: string;
};

/** How a call ended, as `WebMCP.toolResponded` tells it. */
type Response = {
  invocationId: string;
  status: "Completed" | "Canceled" | "Error";
  output?: unknown;
  errorText?: string;
  exception?: { className?: string; description?: string };
};

/** A call under way, settled when the page answers it. */
type Pending = {
  resolve(value: unknown): void;
  reject(error: Error): void;
};

/** What the page answered, as a Run's result: JSON when it reads as JSON. */
const parsed = (output: unknown): unknown => {
  if (typeof output !== "string") return output;
  try {
    return JSON.parse(output) as unknown;
  } catch {
    return output;
  }
};

/** The tool's own reason a call failed, as the page threw it: the first line
 * of the exception, without the "Error: " a plain `Error` puts before it. */
export function failureOf(response: Response): string {
  if (response.status === "Canceled") return "The call was canceled.";
  const thrown = response.exception?.description?.split("\n")[0];
  if (thrown)
    return response.exception?.className === "Error"
      ? thrown.replace(/^Error: /, "")
      : thrown;
  return response.errorText || "The tool failed.";
}

const NO_TOOLS: readonly ToolInfo[] = Object.freeze([]);

/** A page's own WebMCP tools, as a Session's Inspector lists and runs them. */
export type PageWebMcpTools = {
  /** The same array comes back until the page's tools change. */
  list(): readonly ToolInfo[];
  subscribe(listener: () => void): () => void;
  /** Runs `name` on the page as a Run of the Caller `by`. */
  run(name: string, input: unknown, by: string): Promise<unknown>;
};

const readers = new WeakMap<Page, PageWebMcpTools>();

/**
 * The WebMCP tools of `page`'s main frame, followed as they change, with
 * each call recorded in `runLog`: the Inspector's own under its Caller, and
 * any other under `webmcp`. One reader per page. A browser without WebMCP,
 * or a Playwright whose browser has no WebMCP domain, gives no tools.
 */
export function pageWebMcpToolsOf(page: Page, runLog: RunLog): PageWebMcpTools {
  const found = readers.get(page);
  if (found) return found;

  // The main frame's alone, since a name is unique only within one
  // document; by id, since a tool registered again gets a new one.
  const registered = new Map<string, DomainTool>();
  let mainFrame: string | undefined;
  let tools = NO_TOOLS;
  const listeners = new Set<() => void>();
  /** Calls under way, by invocation id: the Inspector's and others'. */
  const pending = new Map<string, Pending>();
  /** Calls the log records whose answer may come before the log awaits it,
   * and those answers. */
  const awaited = new Set<string>();
  const early = new Map<string, Response>();
  /** The invocation ids of the Inspector's own calls in this document,
   * kept after each answer, since the browser's word of the call can come
   * after it. */
  const own = new Set<string>();
  /** The Inspector's calls the browser has not yet given an id. */
  const invoking = new Set<Promise<unknown>>();

  const publish = () => {
    tools = Object.freeze(
      [...registered.values()].map((tool): ToolInfo => ({
        name: tool.name,
        authorDescription: tool.description,
        agentDescription: tool.description,
        inputSchema: tool.inputSchema ?? { type: "object" },
        group: "webmcp",
        available: true,
        ...(tool.annotations?.consequential
          ? { destructive: true as const }
          : {}),
      }))
    );
    for (const listener of [...listeners]) listener();
  };

  const settle = (response: Response) => {
    const call = pending.get(response.invocationId);
    if (!call) {
      // An answer to a call nothing records, as one in a frame, is dropped.
      if (awaited.has(response.invocationId))
        early.set(response.invocationId, response);
      return;
    }
    pending.delete(response.invocationId);
    awaited.delete(response.invocationId);
    if (response.status === "Completed") call.resolve(parsed(response.output));
    else call.reject(new Error(failureOf(response)));
  };
  const awaitAnswer = (invocationId: string) =>
    new Promise<unknown>((resolve, reject) => {
      pending.set(invocationId, { resolve, reject });
      const answered = early.get(invocationId);
      if (answered) {
        early.delete(invocationId);
        settle(answered);
      }
    });
  /** Ends every call under way with `reason`: its answer will not come. */
  const abandon = (reason: string) => {
    for (const call of pending.values()) call.reject(new Error(reason));
    pending.clear();
    awaited.clear();
    early.clear();
    own.clear();
  };

  /** Records another caller's call, once no call of the Inspector's could
   * still turn out to be it: the browser tells the Inspector a call's id
   * before it tells of the call, but the two can arrive in one turn. */
  const recordOther = async (
    invocationId: string,
    name: string,
    input: string
  ) => {
    await Promise.allSettled([...invoking]);
    if (own.has(invocationId)) return;
    void runLog
      .record(
        name,
        parsed(input),
        { by: callers.webmcp },
        () => awaitAnswer(invocationId),
        { inPage: true }
      )
      // The log has recorded the failure; nobody else awaits this Run.
      .catch(() => {});
  };

  /** Lists the page's tools afresh: enabling the domain tells of each one
   * registered now. */
  const readAgain = async (session: CDPSession) => {
    await session.send("WebMCP.disable");
    registered.clear();
    await session.send("WebMCP.enable");
    publish();
  };

  const devtools: Promise<CDPSession | undefined> = (async () => {
    const session = await page.context().newCDPSession(page);
    try {
      session.on("WebMCP.toolsAdded", ({ tools: added }) => {
        for (const tool of added as DomainTool[])
          if (tool.frameId === mainFrame) registered.set(tool.toolId, tool);
        publish();
      });
      session.on("WebMCP.toolsRemoved", ({ tools: removed }) => {
        for (const { toolId } of removed) registered.delete(toolId);
        publish();
      });
      session.on(
        "WebMCP.toolInvoked",
        ({ frameId, invocationId, toolName, input }) => {
          if (frameId !== mainFrame || !toolName) return;
          awaited.add(invocationId);
          if (!own.has(invocationId))
            void recordOther(invocationId, toolName, input);
        }
      );
      session.on("WebMCP.toolResponded", (response) =>
        settle(response as Response)
      );
      // A new document in the main frame ends the old one's calls. Its tools
      // are read again, since a tool it registered before this word came may
      // have named a main frame not yet known.
      session.on("Page.frameNavigated", ({ frame }) => {
        if (frame.parentId !== undefined) return;
        mainFrame = frame.id;
        abandon("The page navigated before the tool answered.");
        void readAgain(session).catch(() => {});
      });
      const { frameTree } = await session.send("Page.getFrameTree");
      mainFrame = frameTree.frame.id;
      await session.send("Page.enable");
      // Tells of every tool registered so far.
      await session.send("WebMCP.enable");
      return session;
    } catch (error) {
      await session.detach().catch(() => {});
      throw error;
    }
  })().catch(() => undefined);
  page.once("close", () =>
    abandon("The page closed before the tool answered.")
  );
  page.on("crash", () => abandon("The page crashed before the tool answered."));

  const reader: PageWebMcpTools = {
    list: () => tools,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    run: (name, input, by) =>
      runLog.record(
        name,
        input,
        { by },
        async () => {
          const session = await devtools;
          if (!session)
            throw new Error("The browser offers no WebMCP to run the tool on.");
          const tool = [...registered.values()].find(
            (candidate) => candidate.name === name
          );
          if (!tool || mainFrame === undefined)
            throw new Error(
              `The page no longer registers a WebMCP tool "${name}".`
            );
          const invoked = session.send("WebMCP.invokeTool", {
            frameId: mainFrame,
            toolId: tool.toolId,
            input: (input ?? {}) as Record<string, string>,
          });
          invoking.add(invoked);
          let invocationId: string;
          try {
            ({ invocationId } = await invoked);
          } finally {
            invoking.delete(invoked);
          }
          own.add(invocationId);
          awaited.add(invocationId);
          return await awaitAnswer(invocationId);
        },
        { inPage: true }
      ),
  };
  readers.set(page, reader);
  return reader;
}

/**
 * `session` with the page's own WebMCP tools listed after its Page Object
 * Tools and run on the page. A name both have is the Page Object Tool's,
 * since a Session's commands reach only that one (ADR-0074).
 */
export function withPageWebMcpTools(
  session: InspectorSession,
  webMcp: PageWebMcpTools
): InspectorSession {
  let own: readonly ToolInfo[] | undefined;
  let external: readonly ToolInfo[] | undefined;
  // Stryker disable next-line ArrayDeclaration: equivalent, list() fills it on its first call, since no list is `undefined`.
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
