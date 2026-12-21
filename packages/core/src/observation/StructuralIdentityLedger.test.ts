import { describe, expect, it } from "vitest";
import { StructuralTree } from "../tree/StructuralTree";
import { SyntheticAriaRefFactory } from "../tree/SyntheticAriaRefFactory";
import { AriaRefSchema } from "../tree/StructuralTypes";
import { StructuralIdentityLedger } from "./StructuralIdentityLedger";

const ref = AriaRefSchema.parse;

function tree(...lines: string[]): StructuralTree {
  return StructuralTree.fromAriaSnapshotYaml(
    lines.join("\n"),
    new SyntheticAriaRefFactory()
  );
}

describe("StructuralIdentityLedger", () => {
  it("makes every ref it observed an alias of the identity's current ref", () => {
    const ledger = new StructuralIdentityLedger();
    ledger.advance(tree('- button "Save" [ref=e1]'));
    ledger.advance(tree('- button "Save" [ref=e7]'));
    ledger.advance(tree('- button "Save" [ref=e9]'));

    for (const requested of ["e1", "e7", "e9"])
      expect(ledger.resolve(ref(requested))).toEqual({
        status: "resolved",
        requestedRef: ref(requested),
        currentRef: ref("e9"),
      });
    expect(ledger.resolve(ref("e2"))).toMatchObject({ reason: "unknown-ref" });
  });

  it("records a removal as an unresolved state", () => {
    const ledger = new StructuralIdentityLedger();
    ledger.advance(tree('- button "Save" [ref=e1]'));
    ledger.advance(
      tree('- button "Save" [ref=e1]', '- status "Saved" [ref=e2]')
    );
    ledger.advance(tree('- button "Save" [ref=e1]'));

    expect(ledger.resolve(ref("e2"))).toMatchObject({
      status: "unresolved",
      reason: "removed",
    });
  });

  it("resolves every ref the latest observation printed after a wrapper above the root came and went", () => {
    const ledger = new StructuralIdentityLedger();
    ledger.advance(
      tree("- generic [ref=e5]:", '  - main "Playground" [ref=e12]')
    );
    ledger.advance(
      tree(
        "- generic [ref=e1]:",
        "  - generic [ref=e2]:",
        "    - generic [ref=e5]:",
        "      - main [ref=e76]",
        '  - dialog "Archive item" [ref=e64]'
      )
    );
    for (const printed of ["e1", "e5", "e64"])
      expect(ledger.resolve(ref(printed))).toMatchObject({
        currentRef: ref(printed),
      });

    ledger.advance(
      tree("- generic [ref=e5]:", '  - main "Playground" [ref=e98]')
    );
    for (const printed of ["e5", "e98"])
      expect(ledger.resolve(ref(printed))).toMatchObject({
        currentRef: ref(printed),
      });
  });

  it("lets a ref printed again continue its identity after that identity was ambiguous", () => {
    const ledger = new StructuralIdentityLedger();
    ledger.advance(tree('- button "Item" [ref=e1]'));
    ledger.advance(
      tree('- button "Item" [ref=e2]', '- button "Item" [ref=e3]')
    );
    for (const printed of ["e2", "e3"])
      expect(ledger.resolve(ref(printed))).toMatchObject({
        currentRef: ref(printed),
      });

    ledger.advance(tree('- button "Item" [ref=e1]'));
    expect(ledger.resolve(ref("e1"))).toMatchObject({ currentRef: ref("e1") });
  });

  it("follows a node's own ref over a structural match to another identity", () => {
    const ledger = new StructuralIdentityLedger();
    ledger.advance(
      tree('- button "Save" [ref=e1]', '- button "Undo" [ref=e2]')
    );
    ledger.advance(tree('- button "Save" [ref=e3]'));
    expect(ledger.resolve(ref("e1"))).toMatchObject({ currentRef: ref("e3") });

    ledger.advance(
      tree('- button "Save" [ref=e3]', '- button "Undo" [ref=e2]')
    );
    expect(ledger.resolve(ref("e2"))).toMatchObject({ currentRef: ref("e2") });
    expect(ledger.resolve(ref("e1"))).toMatchObject({ currentRef: ref("e3") });
  });

  it("leaves a ref unresolved as ambiguous when two nodes claim its identity", () => {
    const ledger = new StructuralIdentityLedger();
    ledger.advance(tree('- button "Item" [ref=e1]'));
    ledger.advance(
      tree('- button "Item" [ref=e2]', '- button "Item" [ref=e3]')
    );

    expect(ledger.resolve(ref("e1"))).toMatchObject({
      status: "unresolved",
      reason: "ambiguous",
    });
  });

  it("rejects an observation in which two nodes share a ref and keeps no part of it", () => {
    const ledger = new StructuralIdentityLedger();

    expect(() =>
      ledger.advance(tree('- button "A" [ref=e1]', '- button "B" [ref=e1]'))
    ).toThrow("Structural Ref e1 names more than one node");
    expect(ledger.resolve(ref("e1"))).toMatchObject({ reason: "unknown-ref" });

    ledger.advance(tree('- button "A" [ref=e1]'));
    expect(ledger.resolve(ref("e1"))).toMatchObject({ currentRef: ref("e1") });
  });

  it("reconciles the next observation against the last accepted one after a rejection", () => {
    const ledger = new StructuralIdentityLedger();
    ledger.advance(tree('- button "Save" [ref=e1]'));

    expect(() =>
      ledger.advance(
        tree('- button "Save" [ref=e3]', '- status "Saved" [ref=e3]')
      )
    ).toThrow("Structural Ref e3 names more than one node");
    expect(ledger.resolve(ref("e1"))).toMatchObject({ currentRef: ref("e1") });
    expect(ledger.resolve(ref("e3"))).toMatchObject({ reason: "unknown-ref" });

    ledger.advance(tree('- button "Save" [ref=e5]'));
    expect(ledger.resolve(ref("e1"))).toMatchObject({ currentRef: ref("e5") });
  });
});
