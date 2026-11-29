// test-config has no test lane, and the browser package depends on it and runs its unit tests in Node.
import { CompatRunCheck } from "@ayme-dev/test-config/compat-run-check";
import { afterEach, expect, it, type TaskMeta, vi } from "vitest";
import type { TestModule } from "vitest/node";

const verdict = "Compatibility run: every test ran and passed where it belongs";
const projects = ["launch", "attach"];
const moduleId = "/example.compat.test.ts";
const name = `${moduleId} > example test`;

type State = "passed" | "skipped" | "failed";

function report(
  results: Partial<Record<string, State>>,
  compatProjects?: readonly string[],
  projectsWithPassingTests = projects
) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const modules = projects.map((project) => ({
    moduleId,
    project: { name: project },
    children: {
      allTests: () => [
        ...(projectsWithPassingTests.includes(project)
          ? [
              {
                fullName: "another test",
                result: () => ({ state: "passed" }),
                meta: () => ({}),
              },
            ]
          : []),
        ...(results[project]
          ? [
              {
                fullName: "example test",
                result: () => ({ state: results[project] }),
                meta: (): TaskMeta =>
                  compatProjects === undefined ? {} : { compatProjects },
              },
            ]
          : []),
      ],
    },
  }));

  new CompatRunCheck(projects).onTestRunEnd(
    modules as unknown as TestModule[],
    [],
    "passed"
  );
  return { log, error };
}

afterEach(() => vi.restoreAllMocks());

it("prints the verdict when a shared test passes in both projects", () => {
  const { log, error } = report({ launch: "passed", attach: "passed" });
  expect(log).toHaveBeenCalledWith(`\n${verdict}\n`);
  expect(error).not.toHaveBeenCalled();
});

it("reports a shared test skipped in launch even when it passed in attach", () => {
  const { log, error } = report({ launch: "skipped", attach: "passed" });
  expect(log).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining(`Skipped in "launch": ${name}`)
  );
});

it("prints the verdict for an attach-only test skipped in launch", () => {
  const { log, error } = report({ launch: "skipped", attach: "passed" }, [
    "attach",
  ]);
  expect(log).toHaveBeenCalledWith(`\n${verdict}\n`);
  expect(error).not.toHaveBeenCalled();
});

it("reports an attach-only test skipped in attach even when it passed in launch", () => {
  const { log, error } = report({ launch: "passed", attach: "skipped" }, [
    "attach",
  ]);
  expect(log).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining(`Skipped in "attach": ${name}`)
  );
});

it("reports a shared test missing from a project that ran other tests", () => {
  const { log, error } = report({ launch: "passed" });
  expect(log).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining(`Did not run in "attach": ${name}`)
  );
});

it("reports a test that failed", () => {
  const { log, error } = report({ launch: "failed", attach: "passed" });
  expect(log).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining(`Did not pass: ${name}`)
  );
});

it("reports a project that passed no test", () => {
  const { log, error } = report({ attach: "passed" }, ["attach"], ["attach"]);
  expect(log).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining('The project "launch" passed no test.')
  );
});

it("reports a test skipped in every project", () => {
  const { log, error } = report({ launch: "skipped", attach: "skipped" }, [
    "attach",
  ]);
  expect(log).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(
    `\nCompatibility run incomplete:\n- Skipped in "attach": ${name}\n`
  );
});

it("reports an empty list of declared projects even when the test passed", () => {
  const { log, error } = report({ launch: "passed", attach: "passed" }, []);
  expect(log).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining(`No projects declared: ${name}`)
  );
});
