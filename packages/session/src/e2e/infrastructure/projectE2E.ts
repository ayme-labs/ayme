import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** The names an e2e config and a Playwright config go by. */
const configured = (projectDir: string, name: string) =>
  ["ts", "mts", "js", "mjs"].some((extension) =>
    existsSync(join(projectDir, `${name}.config.${extension}`))
  );

/**
 * The folder of the project's `@e2e-dev/web` when the project tests with
 * e2e: it has an e2e config and no Playwright config, since a project
 * that is moving from one to the other has Page Objects of the older kind.
 */
export function projectE2E(projectDir: string): string | undefined {
  if (!configured(projectDir, "e2e") || configured(projectDir, "playwright"))
    return undefined;
  for (let dir = resolve(projectDir); ; dir = dirname(dir)) {
    const folder = join(dir, "node_modules", "@e2e-dev", "web");
    if (existsSync(folder)) return folder;
    if (dirname(dir) === dir) return undefined;
  }
}
