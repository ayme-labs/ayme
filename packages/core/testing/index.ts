/**
 * Test support: the contract between an aria snapshot and core's tree. A
 * page carrying every WAI-ARIA 1.2 state and property, and the states core's
 * tree drops of those a snapshot of it writes. Core's own test feeds it
 * Playwright's snapshot, and ayme's the pinned capture core parses in a
 * Session, so a Playwright upgrade on either side that starts writing a new
 * state turns its test red.
 */
import { renderCompactStructuralNodeForest } from "../src/projection/CompactStructuralTreeRenderer";
import { projectStructuralNodeForest } from "../src/projection/StructuralProjection";
import { StructuralTree } from "../src/tree/StructuralTree";
import { SyntheticAriaRefFactory } from "../src/tree/SyntheticAriaRefFactory";

/** A body with one element for each WAI-ARIA 1.2 state and property, on a
 * role that supports it, and the native equivalents a page uses instead. The
 * full spec rather than what Playwright writes today, so a state Playwright
 * starts writing is already on the page. */
export const ariaStatesBody = `<main>
<input aria-label="Invalid" aria-invalid="true">
<input aria-label="Grammar" aria-invalid="grammar">
<input aria-label="Spelling" aria-invalid="spelling">
<input aria-label="Valid" aria-invalid="false">
<div role="checkbox" aria-checked="true" aria-label="Checked"></div>
<div role="checkbox" aria-checked="mixed" aria-label="Mixed"></div>
<div role="checkbox" aria-checked="false" aria-label="Unchecked"></div>
<input type="checkbox" aria-label="Native checked" checked>
<input type="checkbox" aria-label="Indeterminate" id="indeterminate">
<button aria-pressed="true">Pressed</button>
<button aria-pressed="mixed">Half pressed</button>
<button aria-expanded="true" aria-controls="panel" aria-haspopup="menu">Expanded</button>
<button aria-expanded="false" aria-haspopup="dialog">Collapsed</button>
<div id="panel" role="region" aria-label="Panel" aria-busy="true" aria-live="polite" aria-atomic="true" aria-relevant="all">panel</div>
<div role="tablist" aria-orientation="vertical"><div role="tab" aria-selected="true">Selected</div><div role="tab" aria-selected="false">Other</div></div>
<button aria-disabled="true">Disabled</button>
<button disabled>Native disabled</button>
<a href="/here" aria-current="page">Current</a>
<a href="/step" aria-current="step">Step</a>
<input aria-label="Required" aria-required="true">
<input aria-label="Native required" required>
<input aria-label="Readonly" aria-readonly="true">
<input aria-label="Native readonly" readonly>
<input role="combobox" aria-label="Combo" aria-autocomplete="list" aria-expanded="false" aria-activedescendant="opt" aria-haspopup="listbox">
<div role="listbox" aria-label="Options" aria-multiselectable="true"><div role="option" id="opt" aria-selected="true" aria-posinset="1" aria-setsize="2">One</div><div role="option" aria-selected="false" aria-posinset="2" aria-setsize="2">Two</div></div>
<div role="textbox" aria-label="Multi" aria-multiline="true" aria-placeholder="Type"></div>
<div role="heading" aria-level="3">Level three</div>
<h2>Native level</h2>
<div role="slider" aria-label="Volume" aria-valuemin="0" aria-valuemax="10" aria-valuenow="4" aria-valuetext="four" tabindex="0"></div>
<div role="dialog" aria-modal="true" aria-label="Modal" aria-describedby="desc" aria-details="desc"><p id="desc">Details</p></div>
<div role="grid" aria-label="Grid" aria-rowcount="2" aria-colcount="2"><div role="row" aria-rowindex="1"><div role="columnheader" aria-colindex="1" aria-sort="ascending" aria-colspan="1">Name</div><div role="gridcell" aria-colindex="2" aria-rowspan="1" aria-readonly="true">x</div></div></div>
<div role="treeitem" aria-level="2" aria-expanded="true" aria-selected="true" aria-grabbed="true" aria-dropeffect="move">Tree item</div>
<button aria-keyshortcuts="Alt+S" aria-roledescription="saver" aria-description="saves" aria-braillelabel="sv" aria-brailleroledescription="svr" aria-errormessage="desc" aria-flowto="panel" aria-owns="desc">Shortcut</button>
<span aria-hidden="true">Hidden</span>
<button aria-labelledby="desc">Labelled</button>
<details open><summary>Open details</summary>inside</details>
<details><summary>Closed details</summary>inside</details>
<input aria-label="Focused" autofocus>
</main>
<script>document.getElementById("indeterminate").indeterminate = true;</script>`;

/** The `[state]` and `[state=value]` segments of one snapshot line. */
const statesOf = (line: string) =>
  (line.match(/\[[^\]]+\]/g) ?? []).filter(
    // ref= is core's identity of the node, which it writes as the node's
    // prefix; cursor=pointer is the AI snapshot's pointer hint, which core
    // keeps as its own flag. Neither is an ARIA state.
    (segment) => !/^\[(ref=|cursor=pointer\])/.test(segment)
  );

/** The lines of a snapshot that are nodes, without its texts and props. */
const nodeLines = (snapshot: string) =>
  snapshot.split("\n").filter((line) => /^\s*- (?!text:|\/)/.test(line));

/**
 * Each state `snapshot` writes on a node that core's tree of it does not, as
 * "<snapshot line> → core drops <state>"; empty when core keeps them all.
 */
export function statesCoreDrops(snapshot: string): string[] {
  const tree = StructuralTree.fromAriaSnapshotYaml(
    snapshot,
    new SyntheticAriaRefFactory()
  );
  const core = renderCompactStructuralNodeForest(
    projectStructuralNodeForest({
      roots: tree.getRootNodes(),
      structuralNode: (node) => node,
      children: (node) => node.children,
    })
  );
  // Both write one line per node in the page's order, so the n-th node line
  // of one is the n-th of the other: a node without a ref is checked too.
  const coreNodes = nodeLines(core);
  const snapshotNodes = nodeLines(snapshot);
  if (coreNodes.length !== snapshotNodes.length)
    throw new Error(
      `Core's tree has ${coreNodes.length} nodes and the snapshot ${snapshotNodes.length}.`
    );
  return snapshotNodes.flatMap((line, index) =>
    statesOf(line)
      .filter((state) => !statesOf(coreNodes[index]!).includes(state))
      .map((state) => `${line.trim()} → core drops ${state}`)
  );
}
