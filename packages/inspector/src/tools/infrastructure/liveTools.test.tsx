import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";

import type { Ayme, ToolInfo } from "@ayme-dev/ayme";
import {
  createInspectorContract,
  type InspectorSession,
} from "@ayme-dev/ayme/internal";

import { createInspectorClient } from "../../shared/infrastructure";
import { useLiveTools, type LiveTools } from "./liveTools";
import { asStartedAyme, startedAyme } from "../../../testing/tools/startedAyme";

// Unit tests: the Inspector's one source of the tools the panel can run, read
// through the contract client over a stand-in started session that the test
// changes and announces.

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const addItem: ToolInfo = {
  name: "ListPage.addItem",
  authorDescription: "Add an item to the list.",
  agentDescription: "Add an item to the list.",
  inputSchema: { type: "object" },
  group: "pageObject",
  available: true,
};
const getPageContext: ToolInfo = {
  name: "snapshot",
  authorDescription: "Read the page.",
  agentDescription: "Read the page.",
  inputSchema: { type: "object" },
  group: "agent",
  available: true,
};

const unmounts: (() => void)[] = [];
let session: Ayme | undefined = asStartedAyme();
let announceSession: (ayme: Ayme | undefined) => void = () => {};
const client = createInspectorClient(
  createInspectorContract({
    started: () => session as unknown as InspectorSession | undefined,
    subscribeToStarted: (listener) => {
      announceSession = listener;
      return () => {};
    },
    highlights: { set: async () => {} },
    registry: {
      pageObjects: () => [],
      pomDefinitions: () => [],
      subscribe: () => () => {},
    },
    look: async () => {
      throw new Error("No look in this test.");
    },
    keyedRefs: async () => [],
    pomDefinitionText: () => "",
    demo: () => {},
  })
);

afterEach(() => {
  for (const unmount of unmounts.splice(0)) act(unmount);
  startedAyme.reset();
  session = asStartedAyme();
});

/** Renders a component that reads the live tools; returns each read. */
async function renderReader() {
  const seen: LiveTools[] = [];
  function Reader() {
    seen.push(useLiveTools(client));
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Reader />));
  unmounts.push(() => root.unmount());
  return seen;
}

function list(tools: readonly ToolInfo[]) {
  startedAyme.tools.list.mockReturnValue(tools);
}

const announce = () => startedAyme.announce();

it("gives the live tools", async () => {
  list([getPageContext, addItem]);

  const seen = await renderReader();

  expect(seen.at(-1)).toEqual({ live: [getPageContext, addItem] });
});

it("keeps a listed tool that is unavailable, with its reason", async () => {
  const clear: ToolInfo = {
    ...addItem,
    name: "ListPage.clear",
    available: false,
    reason: "Nothing to clear",
  };
  list([getPageContext, clear]);

  const seen = await renderReader();

  expect(seen.at(-1)?.live).toEqual([getPageContext, clear]);
});

it("hands out the same value until something changes", async () => {
  list([getPageContext]);
  const seen = await renderReader();
  const loaded = seen.at(-1);

  await act(async () => announce());

  expect(seen.at(-1)).toBe(loaded);
});

it("gives no tools while no session is started, and follows the next one", async () => {
  session = undefined;
  list([getPageContext]);
  const seen = await renderReader();
  expect(seen.at(-1)).toEqual({ live: [] });

  session = asStartedAyme();
  await act(async () => announceSession(session));
  list([getPageContext, addItem]);
  await act(async () => announce());

  expect(seen.at(-1)?.live).toEqual([getPageContext, addItem]);
});
