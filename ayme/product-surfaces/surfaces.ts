import type { Consumers, Surfaces } from "./types";

export const consumers = {
  appDeveloper: {
    name: "App developer",
    who: "A developer who uses ayme with their web app",
    goal: "Have their coding agent drive the app through its page objects while they develop",
    sources: [
      "README.md",
      "docs/guide/start/what-is-ayme.md",
      "docs/guide/start/install.md",
    ],
  },
  appTester: {
    name: "App tester",
    who: "Whoever writes the app's Playwright tests, a developer or a QA engineer",
    goal: "Record a flow and get page objects and a test from it, with no ayme in the app",
    sources: ["packages/cli/README.md", "docs/guide/guides/recorder.md"],
  },
  prospect: {
    name: "Prospect",
    who: "A developer who has not adopted ayme yet",
    goal: "See what ayme does and decide whether it fits their app",
    sources: [
      "README.md",
      "docs/guide/start/what-is-ayme.md",
      "https://ayme.dev/playground/",
    ],
  },
  codingAgent: {
    name: "Coding agent",
    who: "An AI coding assistant such as Claude Code, Codex or Cursor that works in the developer's project",
    goal: "Drive and read the app the developer has open with fewer, surer steps, and set ayme up or turn recordings into tests",
    sources: [
      "docs/guide/guides/connect-an-agent.md",
      "docs/guide/guides/coding-agent-skill.md",
    ],
  },
  reviewer: {
    name: "Reviewer",
    who: "A person who reviews a pull request whose agent ran the product-surfaces skill",
    goal: "See what each consumer will notice of a change without reading its code",
    sources: ["skills/product-surfaces/references/review.md"],
  },
} satisfies Consumers;

export const surfaces = {
  corePackage: {
    name: "Core package (`@ayme-dev/ayme`)",
    what: "The core package a developer installs into their project, which marks page objects and their actions and runs them for a Session or a Playwright test",
    consumers: {
      appDeveloper:
        "Marks page objects and their actions, lists them for a Session, and reads the errors it reports",
    },
    sources: ["packages/ayme", "docs/guide/reference/ayme.md"],
  },
  aymeCommand: {
    name: "`ayme` command's Sessions",
    what: "The Session commands of the `ayme` command of @ayme-dev/cli: `ayme open` and `ayme attach` start a Session on a browser the agent's automation drives; `ayme page-objects`, `ayme tools` and `ayme call` read the screen and run the project's Page Object Tools, on the Tab `--tab` names or the active one, and answer that a dialog is open when one is; `ayme detach` and `ayme close` end a Session, and first save a recording that runs on it, and `ayme list` lists a folder's Sessions, each named with `-s=<name>` or `AYME_SESSION`; `--json` prints a Session's answers as JSON; `ayme inspect` prints the address of the Session's Inspector, to open in a browser, and `ayme mcp` shows it in an Agent App's chat, where its experimental `ayme_capture` also starts a recording with the Recorder and `ayme_capture_status` tells the agent how it ended; @ayme-dev/mcp installs the same command",
    consumers: {
      appDeveloper:
        "Starts and ends a Session beside their own browser, opens its Inspector, and registers `ayme mcp` in their Agent App",
      codingAgent:
        "Starts a Session on the browser its automation drives, reads the screen's Page Objects, calls their tools, and answers a dialog the Session reports with its own automation",
    },
    sources: [
      "packages/cli/src/readCommand.ts",
      "packages/cli/src/session.ts",
      "packages/cli/src/answer.ts",
      "packages/cli/src/mcp.ts",
      "packages/cli/src/recorderApp.ts",
      "packages/cli/src/sessionRecorder.ts",
      "packages/session",
      "docs/guide/guides/connect-an-agent.md",
      "docs/guide/guides/inspector.md",
    ],
  },
  inspector: {
    name: "Inspector",
    what: "The panel that shows the page's page objects and tools, in a Session's window, in an agent app's chat, or over the playground's page",
    consumers: {
      appDeveloper: "Looks at what the agent sees and runs tools by hand",
      codingAgent:
        "Hands the developer the Inspector's window address or shows it in the chat",
    },
    sources: ["packages/inspector", "docs/guide/guides/inspector.md"],
  },
  browserAutomation: {
    name: "The agent's own browser automation",
    what: "The outside browser tools a coding agent already uses, such as Playwright MCP, Playwright CLI or agent-browser, which ayme works beside",
    consumers: {
      codingAgent:
        "Opens and drives the app's page with it, while ayme adds the page's own actions",
      appDeveloper:
        "Sets one up for their agent, as ayme brings none of its own for coding agents",
    },
    sources: [
      "https://github.com/microsoft/playwright-mcp",
      "skills/ayme/references/browser-automation-tools.md",
      "docs/guide/guides/connect-an-agent.md",
    ],
  },
  recorderCommand: {
    name: "`ayme capture` command",
    what: "The `ayme` command of @ayme-dev/cli. `ayme capture` opens the app at an address in Chromium for recording, with options to open it without a window, to start already recording, and to load or save a login; with `--cdp=<url>` instead, it records a Chromium that is already running. When Chromium cannot be opened, it names Playwright's own command that installs it. When the recording ends, it prints where the package is saved, how many steps were recorded with less and how many places may be missing something, and what the save left out, and exits with 0, 1 or 2. It also prints its help and its version",
    consumers: {
      appTester: "Starts a recording, and loads or saves a login",
      codingAgent:
        "Runs the recording command for the user when the ayme-capture skill tells it to, and acts on its exit code",
    },
    sources: [
      "packages/cli",
      "packages/recorder",
      "docs/guide/guides/recorder.md",
    ],
  },
  recorderWindow: {
    name: "Recorder window and page toolbar",
    what: "The window beside the recorded app, or in an Agent App's chat, and the small toolbar on the page, where a recording is started, paused, edited and finished",
    consumers: {
      appTester:
        "Records a flow, marks what must be visible, discards wrong steps and finishes the recording",
      appDeveloper:
        "Records a flow in their Agent App's chat, and their agent hears where the recording is when they finish",
      codingAgent:
        "Is told in the chat where the Recording Package is when the developer finishes",
    },
    sources: ["packages/recorder-window", "packages/cli/README.md"],
  },
  recordingPackage: {
    name: "Recording Package",
    what: "The saved recording files: each page visit, each step and what it changed, plus a browser trace. It says where it may be missing something: Recording Gaps and the parts of an entry it could not read",
    consumers: {
      codingAgent:
        "Reads a recording and turns it into page objects and a test that replays the flow",
      appTester:
        "Finds the latest recording in the project and hands it to the agent",
    },
    sources: ["packages/recorder/src/contract", "skills/ayme-capture/SKILL.md"],
  },
  agentSkills: {
    name: "Coding agent skills",
    what: "The instruction sets ayme ships for coding agents: setting ayme up, turning recordings into tests, and listing a product's users and surfaces",
    consumers: {
      appDeveloper: "Installs the setup skill into their project",
      appTester: "Installs the recorder skill into their project",
      codingAgent:
        "Follows a skill to set ayme up, design page objects, turn a recording into a test, or review changes by what users will notice",
    },
    sources: [
      "skills/ayme",
      "skills/ayme-capture",
      "skills/product-surfaces",
      "docs/guide/guides/coding-agent-skill.md",
    ],
  },
  reviewPage: {
    name: "Review page",
    what: "The HTML page the product-surfaces skill draws from a review, for a host to show beside the change",
    consumers: {
      reviewer:
        "Reads the change by story or by surface, filters it, watches its recordings, and opens its captures, ledger and links",
    },
    sources: [
      "skills/product-surfaces/assets/page.mjs",
      "skills/product-surfaces/references/page.md",
    ],
  },
  documentation: {
    name: "Documentation",
    what: "The ayme documentation site and the same pages on GitHub, plus the repository's readme",
    consumers: {
      appDeveloper:
        "Follows the install steps, the guides and the reference, and looks up problems",
      appTester:
        "Reads how to record a flow and turn it into page objects and a test",
      prospect: "Reads what ayme is and what it does",
      codingAgent:
        "Reads the guides and reference while setting ayme up for the developer",
    },
    sources: [
      "docs/guide",
      "README.md",
      ".github/workflows/deploy-playground-and-docs.yml",
      "https://ayme-labs.github.io/ayme/docs/",
    ],
  },
  releasedPackages: {
    name: "Released packages",
    what: "The ayme packages as published on npm, including @ayme-dev/cli and @ayme-dev/mcp: each one's name, version, readme and what installing it needs, and each version's release notes",
    consumers: {
      appDeveloper:
        "Installs and updates the packages for their app and the `ayme` command, and reads their readmes and release notes",
      appTester:
        "Installs and updates @ayme-dev/cli, and reads its readme and release notes",
      codingAgent:
        "Installs the right packages and versions while setting ayme up or recording, and reads their readmes",
    },
    sources: [
      "release-please-config.json",
      ".release-please-manifest.json",
      ".github/workflows/release.yml",
      "scripts/next-version.mjs",
      "scripts/publish-packages.mjs",
      "packages/ayme/README.md",
      "packages/cli/README.md",
      "packages/mcp/README.md",
    ],
  },
  playground: {
    name: "Playground",
    what: "A small list app with the Inspector's panel over it, deployed publicly from the main branch: the page hosts ayme itself, so nothing is installed",
    consumers: {
      prospect:
        "Tries the list app, runs its Page Object actions from the Inspector and reads each Run",
    },
    sources: [
      "apps/playground",
      ".github/workflows/deploy-playground-and-docs.yml",
      "https://ayme.dev/playground/",
    ],
  },
} satisfies Surfaces<keyof typeof consumers>;
