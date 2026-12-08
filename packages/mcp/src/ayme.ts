#!/usr/bin/env node
// This package's `ayme` is @ayme-dev/cli's: it runs that command's file in
// this process, with the arguments as they came. The package has no command
// of its own, so that a project which has both gets one `ayme` whichever
// package's file its package manager links.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const manifest = createRequire(import.meta.url).resolve(
  "@ayme-dev/cli/package.json"
);
const { bin } = JSON.parse(readFileSync(manifest, "utf8")) as {
  bin: { ayme: string };
};
await import(pathToFileURL(join(dirname(manifest), bin.ayme)).href);
