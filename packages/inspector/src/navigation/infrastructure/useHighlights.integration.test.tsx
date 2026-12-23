import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";

import {
  createHighlights,
  createInspectorContract,
  type InspectorSession,
} from "@ayme-dev/ayme/internal";

import { createInspectorClient, type Look } from "../../shared/infrastructure";
import { useHighlights } from "./useHighlights";

// Integration tests: the page's hover and pin highlights, over hand-made looks.

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** A session with no tools and no Runs, which these tests never read. */
const noSession = {
  tools: { list: () => [], subscribe: () => () => {} },
  runs: { list: () => [], subscribe: () => () => {} },
} as unknown as InspectorSession;

/** A look in which each ref is the element of the target of the same path. */
function lookOf(
  elementsByRef: Record<string, Element>,
  interactionRefs: Record<string, string> = {}
): Look {
  const refs = Object.keys(elementsByRef);
  const targets = refs.map((ref) => ({ path: ref, locator: ref, ref }));
  return {
    state: {
      elements: refs.map((ref) => ({ ref, label: ref })),
      targets,
      targetsByRef: {},
      rootedInstances: {},
      interactionRefs,
    },
    refs: new Set(refs),
    targets,
    targetsByRef: new Map(),
  };
}

/** The highlights on the page: each ref's `ayme-ref=` locator with its style. */
function fakePage() {
  const showing = new Map<string, Record<string, string | number>>();
  return {
    showing,
    locate: (ref: string) => ({
      highlight: async ({
        style,
      }: {
        style: Record<string, string | number>;
      }) => {
        showing.set(ref, style);
        return { dispose: async () => void showing.delete(ref) };
      },
    }),
  };
}

const lineOf = (outline: string | number | undefined) => String(outline);

/** What each ref shows: "hover" (dashed), "pinned" (solid), or nothing. */
function shown(page: ReturnType<typeof fakePage>) {
  return Object.fromEntries(
    [...page.showing].map(([ref, style]) => [
      ref,
      lineOf(style.outline).includes("dashed") ? "hover" : "pinned",
    ])
  );
}

function mountHighlights(page = fakePage()) {
  let highlights!: ReturnType<typeof useHighlights>;
  function Probe() {
    highlights = useHighlights({
      targetsOf: (path) => new Set([path]),
      client: createInspectorClient(
        createInspectorContract({
          session: noSession,
          highlights: createHighlights(page.locate),
          registry: {
            pageObjects: () => [],
            pomDefinitions: () => [],
            subscribe: () => () => {},
          },
          look: async () => {
            throw new Error("No session.");
          },
          keyedRefs: async () => [],
          pomDefinitionText: () => "",
        })
      ),
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  return {
    highlights,
    page,
    settle: () =>
      act(async () => void (await new Promise((r) => setTimeout(r, 0)))),
    unmount: () => act(() => root.unmount()),
  };
}

it("moves both highlights to the target's element in each new look", async () => {
  const { highlights, page, settle, unmount } = mountHighlights();

  highlights.onLook(lookOf({ e1: document.createElement("button") }));
  highlights.hover({ path: "e1" });
  highlights.pin({ path: "e2" });
  highlights.onLook(
    lookOf({
      e1: document.createElement("button"),
      e2: document.createElement("button"),
    })
  );
  await settle();

  expect(shown(page)).toEqual({ e1: "hover", e2: "pinned" });
  highlights.hover(undefined);
  await settle();
  expect(shown(page)).toEqual({ e2: "pinned" });
  unmount();
});

it("highlights the element an Interaction acted on by its ref in each look, and nothing once it is gone", async () => {
  const { highlights, page, settle, unmount } = mountHighlights();
  const recorded = { elementKey: "d1:4" };
  // The element the Interaction recorded as `d1:4` is `e9` in this look.
  highlights.onLook(
    lookOf({ e9: document.createElement("li") }, { "d1:4": "e9" })
  );
  expect(highlights.canHighlight(recorded)).toBe(true);

  highlights.hover(recorded);
  await settle();
  expect(shown(page)).toEqual({ e9: "hover" });

  highlights.onLook(lookOf({ e9: document.createElement("li") }));
  await settle();
  expect(highlights.canHighlight(recorded)).toBe(false);
  expect(shown(page)).toEqual({});
  unmount();
});

it("shows the selection's highlight on an element both layers want", async () => {
  const { highlights, page, settle, unmount } = mountHighlights();
  highlights.onLook(lookOf({ e1: document.createElement("button") }));

  highlights.hover({ path: "e1" });
  highlights.pin({ path: "e1" });
  await settle();

  expect(shown(page)).toEqual({ e1: "pinned" });
  highlights.pin(undefined);
  await settle();
  expect(shown(page)).toEqual({ e1: "hover" });
  unmount();
});

it("removes both highlights when it unmounts", async () => {
  const { highlights, page, settle, unmount } = mountHighlights();
  highlights.onLook(
    lookOf({
      e1: document.createElement("button"),
      e2: document.createElement("button"),
    })
  );
  highlights.hover({ path: "e1" });
  highlights.pin({ path: "e2" });
  await settle();
  expect(page.showing.size).toBe(2);

  unmount();
  await settle();

  expect(page.showing.size).toBe(0);
});

it("sets nothing on the app's elements", async () => {
  const { highlights, settle, unmount } = mountHighlights();
  const element = document.createElement("button");
  highlights.onLook(lookOf({ e1: element }));

  highlights.hover({ path: "e1" });
  highlights.pin({ path: "e1" });
  await settle();

  expect(element.getAttributeNames()).toEqual([]);
  unmount();
});

it("only offers a highlight while its target is connected in the latest look", () => {
  const { highlights, unmount } = mountHighlights();
  const element = document.createElement("button");
  document.body.append(element);
  expect(highlights.canHighlight({ path: "e1" })).toBe(false);
  highlights.onLook(lookOf({ e1: element }));
  expect(highlights.canHighlight({ path: "e1" })).toBe(true);
  expect(highlights.canHighlight({ path: "unknown" })).toBe(false);
  element.remove();
  // The page state is the latest look's: a look that no longer holds e1 ends it.
  highlights.onLook(lookOf({}));
  expect(highlights.canHighlight({ path: "e1" })).toBe(false);
  unmount();
});
