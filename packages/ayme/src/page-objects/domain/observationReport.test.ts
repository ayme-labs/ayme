import { describe, expect, it } from "vitest";

import type { PomMemberObservation } from "../../shared";
import { ownDiagnostics } from "./observationReport";
import type { PomInstanceObservation } from "./pomInstance";

const instance = (
  path: string,
  rootCount: number | undefined
): PomInstanceObservation => ({
  path,
  instance: {},
  className: path ? "Panel" : "Shell",
  present: true,
  memberFailures: new Map(),
  root: undefined,
  predicates: new Map(),
  rootCount,
});

const member = (
  fields: Partial<PomMemberObservation>
): PomMemberObservation => ({
  memberName: "link",
  kind: "locator",
  count: 0,
  ...fields,
});

describe("ayme's own diagnostics that leave something absent", () => {
  it("lists a root that matches several elements, naming a child by its class and path, and none that matches one or none", () => {
    expect(
      ownDiagnostics(
        "Shell",
        [
          instance("", 2),
          instance("panel", 3),
          instance("a", 1),
          instance("b", 0),
          instance("c", undefined),
        ],
        []
      )
    ).toEqual([
      { diagnostic: "Shell: its root matches 2 elements." },
      { diagnostic: "Panel at Shell.panel: its root matches 3 elements." },
    ]);
  });

  it("lists a child or a root that is not a Locator and a child that is not an object, and no other member observation", () => {
    expect(
      ownDiagnostics(
        "Shell",
        [],
        [
          member({
            diagnostic: true,
            error: "Shell: its link is not a browser locator.",
          }),
          // A Locator child that matches several elements leaves nothing out.
          member({
            diagnostic: true,
            warning: "Shell: its link matches 2 elements.",
          }),
          // A failure that is no documented diagnostic.
          member({ error: "Shell: boom" }),
          member({
            kind: "component-root",
            diagnostic: true,
            error: "Shell: its root is not a browser locator.",
          }),
          member({
            kind: "component-root",
            diagnostic: true,
            error: "Panel at Shell.panel: it is not an object.",
          }),
        ]
      )
    ).toEqual([
      { diagnostic: "Shell: its link is not a browser locator." },
      { diagnostic: "Shell: its root is not a browser locator." },
      { diagnostic: "Panel at Shell.panel: it is not an object." },
    ]);
  });
});
