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

/** A screen on `path` holding one node per [role, name]. */
const screen = (at, ...nodes) => ({
  kind: "semantic",
  path: at,
  nodes: new Map(
    nodes.map(([role, name], index) => [
      `n${index}`,
      { ref: { id: `n${index}` }, role, name },
    ])
  ),
});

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
  const run = async (name) => {
    const effect = effects[name];
    if (effect === undefined) throw new Error(`no effect for ${name}`);
    const next = await effect(now);
    if (next !== undefined) now = next;
  };
  const host = {
    traceEligible: true,
    observe: async () => now,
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
    {
      "A.open": () => b,
      "B.save": () => {
        throw new Error("stale");
      },
      "key Enter": () => undefined,
    }
  );
  assert.ok(!passed(result), JSON.stringify(result));
});

test("an alert a call raises after a navigation fails the step, though the start screen showed the same alert", async () => {
  // Recorded where the call raised no alert; it raises one on replay.
  const recorded = await record(
    screen("/a", ["alert", "Payment denied"]),
    { "A.open": () => screen("/b"), "B.pay": () => undefined },
    ["A.open", "B.pay"]
  );
  const result = await replay(
    recorded,
    screen("/a", ["alert", "Payment denied"]),
    {
      "A.open": () => screen("/b"),
      "B.pay": () => screen("/b", ["alert", "Payment denied"]),
    }
  );
  assert.ok(!passed(result), JSON.stringify(result));
});

test("an alert the recording saw appear is allowed, and nothing else of the end screen is required", async () => {
  const result = await replay(
    {
      startPath: "/a",
      endPath: "/a",
      endAnchors: [
        { role: "alert", name: "Payment denied" },
        { role: "heading", name: "Receipt" },
      ],
      goneAnchors: [{ role: "button", name: "Pay" }],
      actions: [call("A.pay")],
    },
    screen("/a", ["button", "Pay"]),
    {
      "A.pay": () =>
        screen("/a", ["button", "Pay"], ["alert", "Payment denied"]),
    }
  );
  assert.ok(passed(result), JSON.stringify(result));
});

test("a step of calls alone is recorded with its end route and the alerts that appeared, and nothing else of its end screen", async () => {
  const recorded = await record(
    screen("/a", ["button", "Pay"]),
    {
      "A.pay": () =>
        screen("/b", ["heading", "Receipt"], ["alert", "Payment denied"]),
    },
    ["A.pay"]
  );
  assert.equal(recorded.endPath, "/b");
  assert.deepEqual(recorded.endAnchors, [
    { role: "alert", name: "Payment denied" },
  ]);
  assert.equal(recorded.goneAnchors, undefined);
  assert.equal(
    recorded.actions.some((action) => "source" in action),
    false
  );
});
