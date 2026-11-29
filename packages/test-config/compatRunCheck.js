// CI also requires this line because a reporter cannot change Vitest's exit code.
const VERDICT = "Compatibility run: every test ran and passed where it belongs";

/** @implements {import("vitest/node").Reporter} */
export class CompatRunCheck {
  /** @param {readonly string[]} projects */
  constructor(projects) {
    this.projects = projects;
  }

  /** @param {ReadonlyArray<import("vitest/node").TestModule>} testModules */
  onTestRunEnd(testModules) {
    /** @type {Map<string, { expectedProjects: readonly string[], byProject: Map<string, string> }>} */
    const states = new Map();
    for (const module of testModules)
      for (const test of module.children.allTests()) {
        const name = `${module.moduleId} > ${test.fullName}`;
        const entry = states.get(name) ?? {
          expectedProjects: test.meta().compatProjects ?? this.projects,
          byProject: new Map(),
        };
        entry.byProject.set(module.project.name, test.result().state);
        states.set(name, entry);
      }

    /** @type {string[]} */
    const problems = [];
    for (const project of this.projects) {
      const passed = [...states.values()].some(
        ({ byProject }) => byProject.get(project) === "passed"
      );
      if (!passed) problems.push(`The project "${project}" passed no test.`);
    }
    for (const [name, { expectedProjects, byProject }] of states) {
      const results = [...byProject.values()];
      if (results.some((state) => state !== "passed" && state !== "skipped"))
        problems.push(`Did not pass: ${name}`);
      else if (results.includes("skipped") && !results.includes("passed"))
        problems.push(`Skipped in every project it ran in: ${name}`);
      for (const project of expectedProjects) {
        const state = byProject.get(project);
        if (state === "skipped")
          problems.push(`Skipped in "${project}": ${name}`);
        else if (state === undefined)
          problems.push(`Did not run in "${project}": ${name}`);
      }
    }

    if (problems.length === 0) {
      console.log(`\n${VERDICT}\n`);
      return;
    }
    console.error(
      `\nCompatibility run incomplete:\n- ${problems.join("\n- ")}\n`
    );
  }
}
