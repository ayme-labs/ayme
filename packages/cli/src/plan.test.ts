import { describe, expect, it } from "vitest";

import { version } from "../package.json";
import { planOf } from "./plan";

// What the command line does for a command it prints and stops for. Each
// other command reaches its executor as it was read, which the end-to-end
// tests of that command run.

describe("what the command line does for a command", () => {
  it("prints the usage text for help on stdout, and exits with 0", () => {
    expect(planOf({ kind: "help", text: "Usage: x\n" })).toEqual({
      kind: "print",
      stream: "stdout",
      text: "Usage: x\n",
      exitCode: 0,
    });
  });

  it("prints the package's version alone on stdout, and exits with 0", () => {
    expect(planOf({ kind: "version" })).toEqual({
      kind: "print",
      stream: "stdout",
      text: `${version}\n`,
      exitCode: 0,
    });
  });

  it("prints what is wrong on stderr, and exits with 1", () => {
    expect(planOf({ kind: "error", text: "Nope.\n\nUsage: x\n" })).toEqual({
      kind: "print",
      stream: "stderr",
      text: "Nope.\n\nUsage: x\n",
      exitCode: 1,
    });
  });
});
