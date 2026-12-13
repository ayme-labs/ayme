import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { UserConfig } from "@commitlint/types";
import { RuleConfigSeverity } from "@commitlint/types";

const repoRoot = dirname(fileURLToPath(import.meta.url));
const workspaceScopeRoots = ["apps", "packages"] as const;
const additionalScopes = ["skills"] as const;
const scopePattern = /^[a-z0-9-]+$/;

function loadWorkspaceScopes(): string[] {
  const scopes = new Set<string>();

  for (const workspaceRoot of workspaceScopeRoots) {
    const absoluteRoot = join(repoRoot, workspaceRoot);

    if (!existsSync(absoluteRoot) || !statSync(absoluteRoot).isDirectory()) {
      continue;
    }

    for (const entry of readdirSync(absoluteRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }

      const packageJsonPath = join(absoluteRoot, entry.name, "package.json");
      if (!existsSync(packageJsonPath)) {
        continue;
      }

      if (!scopePattern.test(entry.name)) {
        throw new Error(
          `commitlint: workspace directory "${workspaceRoot}/${entry.name}" cannot be used as a scope. Use lowercase letters, numbers, and hyphens.`
        );
      }

      if (scopes.has(entry.name)) {
        throw new Error(
          `commitlint: duplicate workspace scope "${entry.name}" found under apps/ and packages/.`
        );
      }

      scopes.add(entry.name);
    }
  }

  return [...scopes].sort((left, right) => left.localeCompare(right));
}

// The allowed commit types and when to use each. AGENTS.md points here.
const commitTypes = {
  build:
    "Build system configuration, build tooling and runtime package dependencies.",
  chore: "Maintenance that fits no other type.",
  ci: "CI workflows and their actions.",
  devex:
    "Internal material and tooling, including test and analysis tools and their dependencies: AGENTS.md files, READMEs under apps/, ADRs, docs/agents/, docs/testing.md, docs/releasing.md and other internal docs, repo-local skills in .agents/skills/, Devbox, Lefthook hooks, this file and scripts/.",
  docs: "User-facing docs only: the consumer guide in docs/guide/ (the published site), the root README, the package READMEs that serve as npm entry points, and wording-only changes to the consumer skills in skills/. A change to a skill's behaviour is feat(skills) or fix(skills).",
  feat: "A new user-facing capability.",
  fix: "A user-facing bug fix.",
  refactor: "A code change that neither adds a capability nor fixes a bug.",
  style: "Formatting only, with no change in behaviour.",
  test: "Tests and test-only code.",
} as const;
const allowedTypes = Object.keys(commitTypes);
const workspaceScopes = [
  ...new Set([...loadWorkspaceScopes(), ...additionalScopes]),
].sort((left, right) => left.localeCompare(right));
const scopeRules: UserConfig["rules"] =
  workspaceScopes.length === 0
    ? {
        "scope-empty": [RuleConfigSeverity.Error, "always"],
      }
    : {
        "scope-enum": [RuleConfigSeverity.Error, "always", workspaceScopes],
      };

// GitHub adds " (#1614)" to a title when it squashes a pull request, which
// no author can shorten afterwards, so the limit leaves that number out.
const HEADER_LIMIT = 100;
const pullRequestNumber = / \(#\d+\)$/;

const config: UserConfig = {
  plugins: [
    {
      rules: {
        "header-max-length-before-pull-request-number": ({ header }) => {
          const length = (header ?? "").replace(pullRequestNumber, "").length;
          return [
            length <= HEADER_LIMIT,
            `header must not be longer than ${HEADER_LIMIT} characters, the pull request number at its end aside; it has ${length}`,
          ];
        },
      },
    },
  ],
  // A `!` just before the colon, as in `feat!:` or `feat(cli)!:`, marks a
  // change breaking when something a developer wrote stops working or
  // behaves differently: an export, a decorator, an option, a CLI flag, or a
  // tool's input as application code calls it. Release Please then lists it
  // as breaking, and its changelog holds only the title, so the title says
  // what the developer has to change. What an agent reads, such as
  // which tools a channel lists, their descriptions and an agent channel's
  // result format, takes no `!`: the agent learns it from the skill, which
  // changes in the same release, and marking it would teach developers to
  // ignore the mark. A result application code reads through the call an
  // agent makes is the developer's, so changing it takes the `!`. Where a
  // developer would still notice an agent-facing change, such as a shorter
  // default tool list, the changelog says so in one line.
  parserPreset: {
    parserOpts: {
      headerCorrespondence: ["type", "scope", "breaking", "subject"],
      headerPattern: /^([a-z]+)(?:\(([a-z0-9-]+)\))?(!)?: (.+)$/,
    },
  },
  rules: {
    "header-max-length-before-pull-request-number": [
      RuleConfigSeverity.Error,
      "always",
    ],
    "header-trim": [RuleConfigSeverity.Error, "always"],
    "scope-case": [RuleConfigSeverity.Error, "always", "kebab-case"],
    ...scopeRules,
    "subject-empty": [RuleConfigSeverity.Error, "never"],
    "subject-full-stop": [RuleConfigSeverity.Error, "never", "."],
    "type-case": [RuleConfigSeverity.Error, "always", "lower-case"],
    "type-enum": [RuleConfigSeverity.Error, "always", allowedTypes],
  },
};

export default config;
