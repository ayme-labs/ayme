import type { AymeRuns, Run } from "@ayme-dev/ayme";
import { afterEach, expect, it } from "vitest";

import { letRunsThroughInspector } from "./runsThroughInspector";

afterEach(() => {
  document.body.innerHTML = "";
});

const run = (status: Run["status"]) =>
  ({ id: "1", tool: "ListPage.addItem", status }) as Run;

function fakeRuns(list: Run[]) {
  let listener: (runs: readonly Run[]) => void = () => {};
  const runs: AymeRuns = {
    list: () => list,
    subscribe(next) {
      listener = next;
      return () => {
        listener = () => {};
      };
    },
  };
  return { runs, publish: (next: Run[]) => listener(next) };
}

function inspectorHost() {
  const host = document.createElement("ayme-inspector");
  host.dataset.aymeInspectorHost = "";
  document.body.append(host);
  return host;
}

it("makes the panel inert while a Run is running, from the Run already running when it starts", () => {
  const host = inspectorHost();
  const { runs, publish } = fakeRuns([run("running")]);

  letRunsThroughInspector(runs);
  expect(host.hasAttribute("inert")).toBe(true);

  publish([run("failed")]);
  expect(host.hasAttribute("inert")).toBe(false);
  publish([run("succeeded"), { ...run("running"), id: "2" }]);
  expect(host.hasAttribute("inert")).toBe(true);
});

it("gives the panel its clicks back when it stops", () => {
  const host = inspectorHost();
  const { runs, publish } = fakeRuns([]);
  const stop = letRunsThroughInspector(runs);
  publish([run("running")]);

  stop();

  expect(host.hasAttribute("inert")).toBe(false);
  publish([run("running")]);
  expect(host.hasAttribute("inert")).toBe(false);
});
