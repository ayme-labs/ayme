/**
 * The pinned Chrome DevTools MCP as its arms run it: the agent's server
 * entry, attached to the Chrome the harness launched on the mission's start
 * page, as in the agent-browser arms. The guide has Chrome DevTools MCP open
 * the browser itself. Here it cannot: it speaks only over stdio, so the
 * agent's own client starts it, and the start page and the run's Session
 * have to be there before that. Both arms get the same browser, so they
 * differ in ayme alone.
 */
import { createRequire } from "node:module";
import path from "node:path";

import { launchPlainPage, shimDirectory } from "./agentBrowser.ts";
import type { ArmContext, ArmSetup, CommandMcpServer } from "./arms.ts";
import {
  installAymeCommand,
  installAymeSkill,
  startAymeSession,
  type AymeEvidence,
  type HarnessSession,
} from "./ayme.ts";
import { cdpEndpoint, freeLoopbackPort } from "./playwrightMcp.ts";

const require = createRequire(import.meta.url);
const packagePath = require.resolve("chrome-devtools-mcp/package.json");
const manifest = require(packagePath) as {
  version: string;
  bin: Record<string, string>;
};

export function chromeDevtoolsMcpVersion(): string {
  return manifest.version;
}

/**
 * The agent's `chrome-devtools` MCP server entry, on the browser at `port`.
 * Its tools for a page's WebMCP tools are off by default, so the agent gets
 * Chrome DevTools MCP's own tools only. Usage statistics are off, because a
 * run would send them to Google.
 */
export function chromeDevtoolsMcpServer(port: number): CommandMcpServer {
  return {
    command: process.execPath,
    args: [
      path.join(
        path.dirname(packagePath),
        manifest.bin["chrome-devtools-mcp"]!
      ),
      `--browserUrl=${cdpEndpoint(port)}`,
      "--no-usage-statistics",
    ],
  };
}

/**
 * The setup of both arms: the start page on a Chrome the harness launches
 * with a remote-debugging port, and the agent's server entry for it. With
 * ayme, also the `ayme` command and skill, and the run's Session attached to
 * the same port. After the run the Session is detached, then the browser is
 * closed.
 */
async function setUpChromeDevtoolsMcp(
  context: ArmContext,
  withAyme: boolean
): Promise<ArmSetup> {
  const port = await freeLoopbackPort();
  const bin = shimDirectory(context.runDir);
  const aymeSkillDir = withAyme
    ? await installAymeSkill(context.configDir)
    : null;
  if (withAyme) await installAymeCommand(context, bin);
  const page = await launchPlainPage(context, [
    `--remote-debugging-port=${port}`,
  ]);
  let session: HarnessSession | undefined;
  const dispose = async () => {
    // ayme first: it only attaches, and the browser stays the harness's to close.
    await session?.end();
    await page.dispose();
  };
  let aymeEvidence: AymeEvidence | null = null;
  try {
    if (withAyme) {
      session = await startAymeSession(context, { attach: cdpEndpoint(port) });
      aymeEvidence = await session.onStartScreen();
    }
  } catch (error) {
    await dispose();
    throw error;
  }
  return {
    environment: {
      // The server asks npm for a newer version otherwise.
      CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1",
      ...(withAyme
        ? { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` }
        : {}),
    },
    readableDirectories: aymeSkillDir === null ? [] : [aymeSkillDir],
    evidence: {
      ...page.evidence,
      ...aymeEvidence,
      remoteDebuggingPort: port,
    },
    mcpServers: { "chrome-devtools": chromeDevtoolsMcpServer(port) },
    dispose,
  };
}

/** The arm alone: Chrome DevTools MCP on the harness's browser, on Formbricks as it is. */
export function setUpChromeDevtoolsMcpAlone(context: ArmContext) {
  return setUpChromeDevtoolsMcp(context, false);
}

/** The arm with ayme. */
export function setUpChromeDevtoolsMcpWithAyme(context: ArmContext) {
  return setUpChromeDevtoolsMcp(context, true);
}
