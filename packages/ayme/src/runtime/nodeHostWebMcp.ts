// Spike: the WebMCP tools a page registers itself, read from outside the
// page for a Session's Inspector. Not reviewed, not tested; see the spike's
// notes before building on it.
import type { Page } from "@playwright/test";
import type { RunLog } from "../runs/application";
import { callers, type JsonSchema, type ToolInfo } from "../shared";

/** The binding the page reports through, and the watch's place on `window`. */
const BINDING = "__aymeWebMcp";

type PageTool = {
  name: string;
  description: string;
  inputSchema: JsonSchema | null;
  consequential: boolean;
};

type PageReport =
  | { type: "tools" }
  | { type: "call"; id: string; name: string; input: unknown }
  | { type: "result"; id: string; result?: string }
  | { type: "error"; id: string; error: string };

/** The part of `document.modelContext` the reader uses. */
type ModelContext = {
  registerTool(tool: PageRegisteredTool, options?: unknown): Promise<void>;
  getTools?(): Promise<
    {
      name: string;
      description: string;
      inputSchema: JsonSchema | null;
      annotations: { consequentialHint?: boolean } | null;
    }[]
  >;
  executeTool(tool: unknown, input: unknown): Promise<string | null>;
  addEventListener(type: string, listener: () => void): void;
};
type PageRegisteredTool = {
  name: string;
  execute(input: unknown, options: unknown): Promise<unknown>;
};
type Watch = {
  /** Calls the Inspector is making now, by tool name: not an agent's. */
  own: Record<string, number>;
  /** Why the Inspector's last call of a tool failed; `executeTool` drops it. */
  errors: Record<string, string>;
};
type WatchedWindow = Window & {
  __aymeWebMcpWatch?: Watch;
  __aymeWebMcp?: (report: PageReport) => void;
};

/**
 * Runs in the page, before its scripts where it can: reports each change of
 * the page's tools, and each call of a tool registered from now on that the
 * Inspector did not make, with its input and its answer. `toolactivated`
 * names a called tool and nothing else, so the watch wraps `execute`.
 */
function watchWebMcp() {
  const watched = window as WatchedWindow;
  const modelContext = (document as unknown as { modelContext?: ModelContext })
    .modelContext;
  if (watched.__aymeWebMcpWatch || !modelContext) return;
  const watch: Watch = (watched.__aymeWebMcpWatch = { own: {}, errors: {} });
  const report = (message: PageReport) => watched.__aymeWebMcp?.(message);
  const documentId = Math.random().toString(36).slice(2);
  let calls = 0;
  const text = (value: unknown) => {
    try {
      return JSON.stringify(value);
    } catch {
      return JSON.stringify(String(value));
    }
  };
  const reasonOf = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

  modelContext.addEventListener("toolchange", () => report({ type: "tools" }));
  const register = modelContext.registerTool.bind(modelContext);
  modelContext.registerTool = (tool, options) =>
    register(
      {
        ...tool,
        async execute(input, executeOptions) {
          const { name } = tool;
          if ((watch.own[name] ?? 0) > 0) {
            watch.own[name] = (watch.own[name] ?? 1) - 1;
            delete watch.errors[name];
            try {
              return await tool.execute(input, executeOptions);
            } catch (error) {
              watch.errors[name] = reasonOf(error);
              throw error;
            }
          }
          const id = `${documentId}:${++calls}`;
          report({ type: "call", id, name, input });
          try {
            const result = await tool.execute(input, executeOptions);
            report({ type: "result", id, result: text(result) });
            return result;
          } catch (error) {
            report({ type: "error", id, error: reasonOf(error) });
            throw error;
          }
        },
      },
      options
    );
}

const readTools = async (): Promise<PageTool[]> => {
  const modelContext = (document as unknown as { modelContext?: ModelContext })
    .modelContext;
  if (!modelContext?.getTools) return [];
  return (await modelContext.getTools()).map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    consequential: tool.annotations?.consequentialHint === true,
  }));
};

const executeTool = async ({
  name,
  input,
}: {
  name: string;
  input: unknown;
}): Promise<{ result: string | null } | { error: string }> => {
  const modelContext = (document as unknown as { modelContext?: ModelContext })
    .modelContext;
  const tool = (await modelContext?.getTools?.())?.find(
    (candidate) => candidate.name === name
  );
  if (!modelContext || !tool)
    return { error: `The page no longer registers a WebMCP tool "${name}".` };
  const watch = (window as WatchedWindow).__aymeWebMcpWatch;
  const before = watch?.own[name] ?? 0;
  if (watch) watch.own[name] = before + 1;
  try {
    return { result: await modelContext.executeTool(tool, input ?? {}) };
  } catch (error) {
    return {
      error:
        watch?.errors[name] ??
        (error instanceof Error ? error.message : String(error)),
    };
  } finally {
    // A tool registered before the watch never takes its turn off the count.
    if (watch) watch.own[name] = before;
  }
};

const parsed = (text: string | null | undefined): unknown => {
  if (text === null || text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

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
 * The WebMCP tools `page` registers, followed as they change, with each
 * call recorded in `runLog`: the Inspector's own under its Caller, and
 * another agent's under `webmcp`. One reader per page.
 */
export function pageWebMcpToolsOf(page: Page, runLog: RunLog): PageWebMcpTools {
  const found = readers.get(page);
  if (found) return found;

  let tools = NO_TOOLS;
  let version = "[]";
  const listeners = new Set<() => void>();
  const pending = new Map<
    string,
    { resolve(value: unknown): void; reject(error: Error): void }
  >();

  let reading: Promise<void> | undefined;
  let readAgain = false;
  const refresh = (): Promise<void> => {
    if (reading) {
      readAgain = true;
      return reading;
    }
    reading = (async () => {
      do {
        readAgain = false;
        // A read that a navigation interrupts is repeated by the page's
        // next report.
        const read = await page.evaluate(readTools).catch(() => undefined);
        if (!read) continue;
        const next = JSON.stringify(read);
        if (next === version) continue;
        version = next;
        tools = Object.freeze(
          read.map((tool): ToolInfo => ({
            name: tool.name,
            authorDescription: tool.description,
            agentDescription: tool.description,
            inputSchema: tool.inputSchema ?? { type: "object" },
            group: "webmcp",
            available: true,
            ...(tool.consequential ? { destructive: true as const } : {}),
          }))
        );
        for (const listener of [...listeners]) listener();
      } while (readAgain);
    })().finally(() => {
      reading = undefined;
    });
    return reading;
  };

  const onReport = (report: PageReport) => {
    if (report.type === "tools") {
      void refresh();
      return;
    }
    if (report.type === "call") {
      void runLog
        .record(
          report.name,
          report.input,
          { by: callers.webmcp },
          () =>
            new Promise((resolve, reject) =>
              pending.set(report.id, { resolve, reject })
            )
        )
        // The log has recorded the failure; nobody else awaits this Run.
        .catch(() => {});
      return;
    }
    const call = pending.get(report.id);
    pending.delete(report.id);
    if (report.type === "result") call?.resolve(parsed(report.result));
    else call?.reject(new Error(report.error));
  };

  void (async () => {
    await page.exposeBinding(BINDING, (_source, report: PageReport) =>
      onReport(report)
    );
    await page.addInitScript(watchWebMcp);
    // The document already there: tools it registers from now on are watched.
    await page.evaluate(watchWebMcp).catch(() => {});
    await refresh();
  })().catch((error) => {
    console.error("ayme could not watch the page's WebMCP tools.", error);
  });
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    for (const call of pending.values())
      call.reject(new Error("The page navigated before the tool answered."));
    pending.clear();
    void refresh();
  });
  page.on("load", () => void refresh());

  const reader: PageWebMcpTools = {
    list: () => tools,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    run: (name, input, by) =>
      runLog.record(name, input, { by }, async () => {
        const answer = await page.evaluate(executeTool, { name, input });
        if ("error" in answer) throw new Error(answer.error);
        return parsed(answer.result);
      }),
  };
  readers.set(page, reader);
  return reader;
}
