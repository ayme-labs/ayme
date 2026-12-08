// The patched core's replay of a step made only of recorded tool calls, on a
// fake host that serves screens: no browser, no model. The core loads through
// register.mjs, as e2e-patched loads it.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

await import("./register.mjs");
const web = realpathSync(
  fileURLToPath(new URL("../node_modules/@e2e-dev/web", import.meta.url))
);
const core = realpathSync(path.join(path.dirname(web), "core"));
const { StepTraceSession } = await import(
  pathToFileURL(path.join(core, "dist/agent/step-cache.js")).href
);

/** A screen on `at` holding one node per [role, name], or per node given whole. */
const screen = (at, ...nodes) => ({
  kind: "semantic",
  path: at,
  nodes: new Map(
    nodes.map((node, index) => [
      `n${index}`,
      {
        ref: { id: `n${index}` },
        ...(Array.isArray(node) ? { role: node[0], name: node[1] } : node),
      },
    ])
  ),
});
/** A surface that returns pixels: looking at it ends the step's trace eligibility, as e2e's host does. */
const pixels = (at) => ({ kind: "pixels", path: at });

/** A recorded call of `tool`, as the patched recorder keeps one. */
const call = (tool) => ({
  name: "tool",
  summary: `tool ${tool}`,
  tool,
  input: "{}",
});

/**
 * A step's session on a host that starts on `start`, whose tools and key
 * presses change the screen as `effects` say.
 */
function stepOn(start, effects, mode, remainingMs = 60_000) {
  let now = start;
  let eligible = true;
  const run = async (name) => {
    const effect = effects[name];
    if (effect === undefined) throw new Error(`no effect for ${name}`);
    const next = await effect(now);
    if (next !== undefined) now = next;
  };
  const host = {
    get traceEligible() {
      return eligible;
    },
    observe: async () => {
      if (now.kind === "pixels") eligible = false;
      return now;
    },
    actions: { pressKey: (key) => run(`key ${key}`) },
    signal: new globalThis.AbortController().signal,
    remainingMs: () => remainingMs,
    replayTool: (name) => run(name),
  };
  const session = new StepTraceSession(host, {
    instruction: "the step",
    params: {},
    templates: [],
    agent: "agent",
    executor: { name: "scripted" },
    maxActions: 50,
    redact: (text) => text,
    redactCut: (text) => text,
    stepIndex: 0,
    cache: {
      mode,
      staged: [],
      claimKey: () => ({
        keyHash: "key",
        context: {},
        step: { testId: "test", targetId: "web", instructionDigest: "step" },
      }),
    },
  });
  return { session, run };
}

/** The trace a run of `tools`, each a recorded call, saves from `start`. */
async function record(start, effects, tools) {
  const { session, run } = stepOn(start, effects, "read-write");
  await session.captureStart("record");
  for (const tool of tools) {
    await run(tool);
    session.recordGap(tool, { input: {} });
  }
  assert.equal(await session.stage(session.recorder, "done"), "staged");
  return session.cache.staged.at(-1).trace;
}

/** How a replay of `trace` from `start` ends: e2e's step info. */
async function replay(trace, start, effects) {
  // A short step clock: an end check that does not hold polls until it runs
  // out, and these screens never change on their own.
  const { session } = stepOn(start, effects, "read-only", 1_000);
  await session.replayEntry({ payload: { summary: "done", ...trace } });
  return session.info;
}
const passed = (info) => info?.mode === "self-finalized";
const fails = () => {
  throw new Error("stale");
};

test("a step of calls alone passes once its calls ran, though an alert appeared and the screen and route are nothing like the recording", async () => {
  const result = await replay(
    {
      startPath: "/a",
      endPath: "/c",
      endAnchors: [{ role: "heading", name: "Receipt" }],
      goneAnchors: [{ role: "button", name: "Pay" }],
      endWaitMs: 5_000,
      actions: [call("A.pay")],
    },
    screen("/a", ["button", "Pay"]),
    {
      "A.pay": () =>
        screen("/b", ["button", "Pay"], ["alert", "Payment denied"]),
    }
  );
  assert.ok(passed(result), JSON.stringify(result));
});

test("a step of calls alone fails when a call fails with no fallback, on a tool gap, and on a call that may have changed the page", async () => {
  const from = { startPath: "/a", endPath: "/a" };
  const stale = await replay(
    { ...from, actions: [call("A.pay")] },
    screen("/a"),
    { "A.pay": fails }
  );
  assert.ok(!passed(stale), JSON.stringify(stale));
  const gap = await replay(
    { ...from, actions: [{ name: "tool", summary: "tool A.pay" }] },
    screen("/a"),
    {}
  );
  assert.ok(!passed(gap), JSON.stringify(gap));
  const uncertain = await replay(
    { ...from, actions: [call("A.pay")] },
    screen("/a"),
    {
      "A.pay": () => {
        const key = Symbol.for("e2e.patch.pageActions");
        globalThis[key] = (globalThis[key] ?? 0) + 1;
        throw new Error("half done");
      },
    }
  );
  assert.ok(!passed(uncertain), JSON.stringify(uncertain));
});

test("an alert a navigation call brings does not fail a step of calls alone", async () => {
  const recorded = await record(
    screen("/a"),
    { "A.open": () => screen("/b"), "B.pay": () => undefined },
    ["A.open", "B.pay"]
  );
  const result = await replay(recorded, screen("/a"), {
    "A.open": () => screen("/b", ["alert", "Payment denied"]),
    "B.pay": () => undefined,
  });
  assert.ok(passed(result), JSON.stringify(result));
});

test("an older recording's end anchors decide nothing for a step of calls alone", async () => {
  // A roleless text anchor that an alert with the same text would match.
  const result = await replay(
    {
      startPath: "/a",
      endPath: "/a",
      endAnchors: [{ text: "Agent tool" }],
      actions: [call("A.run")],
    },
    screen("/a"),
    { "A.run": () => screen("/a", { role: "alert", name: "Agent tool" }) }
  );
  assert.ok(passed(result), JSON.stringify(result));
});

test("a step of calls alone passes whatever end route it recorded, though a call lands on a surface that returns pixels", async () => {
  for (const endPath of ["/b", "/z"]) {
    const result = await replay(
      { startPath: "/a", endPath, actions: [call("A.open"), call("B.read")] },
      screen("/a"),
      { "A.open": () => pixels("/b"), "B.read": () => undefined }
    );
    assert.ok(passed(result), `${endPath}: ${JSON.stringify(result)}`);
  }
});

test("a step with an own action keeps e2e's end-state check, alerts included", async () => {
  const recorded = {
    startPath: "/a",
    endPath: "/a",
    endAnchors: [{ role: "status", name: "Saved" }],
    actions: [
      call("A.edit"),
      { name: "pressKey", summary: "press Enter", key: "Enter" },
    ],
  };
  const saved = await replay(recorded, screen("/a"), {
    "A.edit": () => undefined,
    "key Enter": () => screen("/a", ["status", "Saved"]),
  });
  assert.ok(passed(saved), JSON.stringify(saved));
  const alerted = await replay(recorded, screen("/a"), {
    "A.edit": () => undefined,
    "key Enter": () =>
      screen("/a", ["status", "Saved"], ["alert", "Payment denied"]),
  });
  assert.ok(!passed(alerted), JSON.stringify(alerted));
});

test("a fallback with an own action that changed nothing is not passed on a route the replay saw before it", async () => {
  // A call opens /b, where Saved already shows; the next call is stale, and its
  // fallback presses a key that does nothing.
  const b = screen("/b", ["status", "Saved"]);
  const recorded = await record(
    screen("/a"),
    { "A.open": () => b, "B.save": () => undefined },
    ["A.open", "B.save"]
  );
  const result = await replay(
    {
      ...recorded,
      healed: {
        at: 1,
        tool: "B.save",
        trace: {
          summary: "done",
          endPath: "/b",
          endAnchors: [{ role: "status", name: "Saved" }],
          actions: [{ name: "pressKey", summary: "press Enter", key: "Enter" }],
        },
      },
    },
    screen("/a"),
    { "A.open": () => b, "B.save": fails, "key Enter": () => undefined }
  );
  assert.ok(!passed(result), JSON.stringify(result));
});

test("a fallback with an own action is judged from the screen just before it, though the recording ends back on the start route", async () => {
  // The calls end on /a; on replay the first opens /b, where Saved already
  // shows, the next is stale, and its fallback presses a key that does nothing.
  const result = await replay(
    {
      startPath: "/a",
      endPath: "/a",
      actions: [call("A.open"), call("B.save")],
      healed: {
        at: 1,
        tool: "B.save",
        trace: {
          summary: "done",
          endPath: "/b",
          endAnchors: [{ role: "status", name: "Saved" }],
          actions: [{ name: "pressKey", summary: "press Enter", key: "Enter" }],
        },
      },
    },
    screen("/a"),
    {
      "A.open": () => screen("/b", ["status", "Saved"]),
      "B.save": fails,
      "key Enter": () => undefined,
    }
  );
  assert.ok(!passed(result), JSON.stringify(result));
});

test("a step of calls alone is recorded with its end route, and nothing a replay compares", async () => {
  const recorded = await record(
    screen("/a", ["button", "Pay"]),
    {
      "A.pay": () =>
        screen("/b", ["heading", "Receipt"], ["alert", "Payment denied"]),
    },
    ["A.pay"]
  );
  assert.equal(recorded.endPath, "/b");
  for (const field of ["endAnchors", "goneAnchors", "endWaitMs"])
    assert.equal(recorded[field], undefined, field);
  assert.equal(
    recorded.actions.some((action) => "source" in action),
    false
  );
});
