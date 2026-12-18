// Plain-words labels for the bug paths of the full model.
const PHASE = {
  off: "Not recording",
  recording: "Recording",
  wrap: "Wrapping up",
  paused: "Paused",
  saving: "Saving",
  saved: "Ended: package saved",
  empty: "Ended: 'empty'",
  failed: "Ended: 'failed'",
};
const GOAL = {
  pause: "to pause",
  save: "to save",
  clear: "to clear",
  quit: "to clear and end",
};
const BOOT = {
  trace: "the trace is starting",
  report: "Playwright is being switched on",
  gate: "the page's gate is being switched on",
};
const STAGE = {
  waiting: "waits its turn",
  takingBefore: "its 'before' is being taken",
  passingOn: "on its way to the page",
  settling: "the page is settling",
  takingAfter: "its 'after' is being taken",
  settled: "complete, not written yet",
};

// What you do, and what the path calls it, for each kind of click.
const CLICK = {
  click: { verb: "click", name: "click" },
  rclick: { verb: "right-click", name: "right-click" },
  mclick: { verb: "middle-click", name: "middle click" },
  lbox: { verb: "click a checkbox", name: "click" },
  mbox: { verb: "middle-click a checkbox", name: "middle click" },
  press: { verb: "press", name: "press" },
  stray: { verb: "press", name: "press" },
};
const clicked = (to, i) =>
  `you ${CLICK[to.kind[i]].verb} (${CLICK[to.kind[i]].name} ${i})`;

const list = (x) => (Array.isArray(x) ? x : Object.values(x ?? {}));
const inList = (v, e) => list(v.lst).includes(e);

const thing = (v, i, n) => {
  const k = v.kind[i];
  if (k === "none") return null;
  // The read an entry's changes run to: its row's, which a read of another
  // page leaves as it was; else the latest read it was given.
  const row = (e) =>
    list(v.newT?.rows).find((r) => r.k === "entry" && r.e === e);
  const upTo = (e) => row(e)?.b ?? v.asnap[e];
  // Its rows show the focus the next click's press moved (TL pressedAfter
  // moves them to that click once it is written).
  const focus = (e) => (row(e)?.f ? ", with the press's focus move" : "");
  const name = `${k === "type" ? "typing" : CLICK[k].name} ${i}`;
  const where = {
    held: "held back by the gate",
    holding: "held back by the gate, the recorder not told yet",
    page: "reached the page",
    picked: "taken by Playwright's picker",
    gone: "never delivered (its document is gone)",
    pressing: "pressed, the button still down",
    pressed: "pressed, no click came; the gate's message on its way",
    untold:
      "pressed, no click came; the gate told nothing (the adapter keeps it)",
    lost: "pressed, no click came; the adapter kept a later press",
  }[v.at[i]];
  const acted =
    k === "press" || k === "stray"
      ? v.made[i].acts
        ? ", the page acted on it"
        : ", it moved only the focus"
      : "";
  const report = {
    none: "no report",
    flying: "report on its way",
    in: "report in",
    lost: "report lost",
  }[v.ev[i]];
  const entries = [i, i + n]
    .filter((e) => v.ent[e] !== "none")
    .map((e) => {
      const what = list(v.prs).includes(e)
        ? "press"
        : {
            click: "held",
            key: "held key",
            rep: "known from its report",
            assert: "assertion",
          }[v.ent[e]];
      if (list(v.tl).includes(e))
        return `${what} entry written (before ${v.bsnap[e]}, after ${upTo(e) || "none"}${focus(e)})`;
      if (inList(v, e))
        return `${what} entry: ${STAGE[v.stage[e]] ?? v.stage[e]}`;
      if (list(v.gaps).includes(e))
        return `${what} entry kept as a Recording Gap`;
      if (v.stage[e] === "keyDone") return "held key passed on";
      return `${what} entry ${v.stage[e] === "out" ? "dropped" : "left behind"}`;
    });
  const more =
    v.keys[i] > 0
      ? `, ${v.keys[i]} more key${v.revFly[i] ? " (revision on its way)" : ""}`
      : "";
  // The change: what the window shows of a fill.
  const window = v.fin?.[i]
    ? ""
    : v.shown?.[i]
      ? `; in the window: text of ${v.txt[i]} key${v.txt[i] > 1 ? "s" : ""}, ${upTo(i) === 0 ? "no changes yet" : `changes up to read ${upTo(i)}${focus(i)}`}`
      : "";
  return `${name}: ${where}${acted}${more}; ${report}${entries.length ? "; " + entries.join(", ") : ""}${window}`;
};

export const state = (v) => {
  const n = Object.keys(v.kind).length;
  const parts = [];
  let p = PHASE[v.phase];
  if (v.phase === "wrap") p += ` ${GOAL[v.goal]}`;
  if (v.phase === "recording" && v.boot !== "none")
    p += ` (${BOOT[v.boot]}; shows ${v.resumed ? "Paused" : "Not recording"})`;
  if (v.phase === "recording" && v.picking !== "off")
    p += v.picking === "on" ? ", picking" : ", Assert visibility pressed";
  if (v.storage === "asked") p += ", the storage state being saved";
  if (v.storage === "failed") p += ", the storage state not saved (a warning)";
  parts.push(p);
  if (v.page === "closed") parts.push("page closed");
  else {
    const gate = v.pickPg
      ? `gate leaves clicks to picking${v.unpick ? " (to be told to stop)" : ""}`
      : `gate ${v.gateOn ? "ON" : "off"}${v.holdPg ? ", holds what follows" : ""}`;
    parts.push(gate);
    if (v.doc > 1) parts.push("on the new page");
    if (v.navFlying) parts.push("navigation under way");
  }
  parts.push(
    `Playwright ${{ none: "off", rec: "reporting", pick: "picking" }[v.mode]}`
  );
  if (v.pkg !== "none")
    parts.push(
      v.pkg === "complete"
        ? `package written (${list(v.pkgHas).length} entries)`
        : "nothing to save"
    );
  for (let i = 1; i <= n; i += 1) {
    const t = thing(v, i, n);
    if (t) parts.push(t);
  }
  if (v.tb !== "off" || v.win !== "off")
    parts.push(`toolbar shows ${v.tb}, window shows ${v.win}`);
  return parts.join(" | ");
};

const changed = (from, to, name) => {
  for (const i of Object.keys(to[name]))
    if (JSON.stringify(from[name][i]) !== JSON.stringify(to[name][i]))
      return Number(i);
  return 0;
};

export const step = (action, from, to) => {
  switch (action) {
    case "YouPressRecord":
      return "you press Record";
    case "YouPressStop":
      return "you press Stop";
    case "YouPressContinue":
      return "you press Continue";
    case "YouPressFinish":
      return "you press Finish";
    case "YouPressFinishAgain":
      return "you press Finish again (ignored)";
    case "YouPressClear":
      return "you press Clear";
    case "YouPressAssert":
      return "you press Assert visibility";
    case "YouLeaveAssert":
      return "you press Assert visibility again, to leave it";
    case "YouDiscard":
      return "you discard an entry";
    case "YouRestore":
      return "you restore an entry";
    case "ClickPicked":
      return `you click (click ${changed(from, to, "at")}): Playwright's picker takes it`;
    case "ClickAfterPicking":
      return `you click (click ${changed(from, to, "at")}): the page still leaves it to picking, Playwright no longer picks`;
    case "ClickHeld": {
      const i = changed(from, to, "at");
      return `${clicked(to, i)}: the gate holds it back${to.at[i] === "holding" ? ", its message to the recorder on its way" : ""}`;
    }
    case "ClickReaches": {
      const i = changed(from, to, "at");
      if (to.at[i] === "picked")
        return `you click (click ${i}): Playwright's picker takes it`;
      return `${clicked(to, i)}: it reaches the page untouched${to.navFlying && !from.navFlying ? " and starts a navigation" : ""}`;
    }
    case "ClickUntouched":
      return `${clicked(to, changed(from, to, "at"))}, released on an element inside the one pressed: the gate lets it reach the page untouched, and tells the recorder`;
    case "PressActs": {
      const i = changed(from, to, "at");
      return `you press (press ${i}): the page ${to.made[i].acts ? "acts on it" : "only moves the focus"}${to.navFlying && !from.navFlying ? " and starts a navigation" : ""}; the gate tells the adapter`;
    }
    case "PressReleased": {
      const i = changed(from, to, "at");
      return `you release press ${i} with no click after it: ${{ page: "the recorder is told", pressed: "the gate's message is on its way", untold: "the gate no longer holds clicks, and tells nothing" }[to.at[i]]}`;
    }
    case "StrayClick": {
      const i = changed(from, to, "at");
      return `you let go of press ${i} on another element: the browser gives the click to an element around both, ${to.hits[i] ? "and it reaches the page untouched" : "and the gate swallows it"}; the recorder is told of the press`;
    }
    case "PressHeard":
      return `the gate's message that no click came of press ${changed(from, to, "at")} reaches the recorder`;
    case "ArrivalSettles":
      return to.pgArriving === "read" && from.pgArriving !== "read"
        ? "the page has settled as it arrived: the recorder reads it"
        : "the page has settled as it arrived (no read is asked)";
    case "TypeHeld":
      return `you type (typing ${changed(from, to, "at")}): the gate holds the key back`;
    case "TypeReaches":
      return `you type (typing ${changed(from, to, "at")}): it reaches the page at once`;
    case "TypeMore":
      return `you type one more key into the same field (typing ${changed(from, to, "keys")})`;
    case "PassGone":
      return `the recorder passes ${changed(from, to, "at")} on: its document is gone, it is dropped`;
    case "PassOn": {
      const i = changed(from, to, "at");
      if (to.at[i] === "picked")
        return `the recorder passes ${i} on: Playwright's picker takes it`;
      return `the recorder passes ${i} on to the page`;
    }
    case "SnapshotTaken":
      return "the recorder reads the page (a snapshot)";
    case "PageSettles":
      return "the page has settled";
    case "ReportArrives": {
      const i = changed(from, to, "ev");
      return `Playwright's report of ${i} reaches the recorder`;
    }
    case "RevisionArrives":
      return `Playwright's revised report of typing ${changed(from, to, "revFly")} reaches the recorder`;
    case "GateSwitchLands":
      return `the page switches its gate ${to.gateOn ? "on" : "off"}${!from.navFlying && to.navFlying ? "; the blank page starts going to its address" : ""}`;
    case "HeldMessageArrives":
      return `the page's message that it holds ${changed(from, to, "at")} reaches the recorder`;
    case "GatesUnpick":
      return "the page is told to stop leaving clicks to picking";
    case "ModeLands":
      return to.mode === "pick" && from.mode !== "pick"
        ? "Playwright starts picking"
        : from.mode === "pick" && to.mode !== "pick"
          ? `Playwright stops picking${to.unpick ? "; the window shows picking off" : ""}`
          : `Playwright's recorder is switched ${to.mode === "none" ? "off" : "on"}`;
    case "TraceLands":
      return {
        on: "the trace starts",
        kept: "the trace is stopped and kept",
        off: "the trace is thrown away",
      }[to.tracing];
    case "SavedArrives":
      return "the package is written, or there was nothing to write";
    case "PackageWriteFails":
      return "the package cannot be written: the recorder fails";
    case "StartRequestFails":
      return "the browser cannot do what Record waits for: Record is answered 'ignored', and the recorder fails";
    case "StorageLands":
      return to.storage === "saved"
        ? "the storage state is saved: the recorder ends"
        : "saving the storage state fails: a warning, and the recorder ends";
    case "TimeLimitPasses":
      return "five seconds pass: the wrap-up gives up waiting";
    case "NavCommits":
      return from.sbPress && !to.sbPress
        ? `the new page loads; the press the adapter kept (press ${from.sbPress}) is told first`
        : "the new page loads";
    case "PageCloses":
      return "you close the page";
    case "TerminalStop":
      return "you stop the recorder from the terminal";
    case "BridgeAnswers":
      return "the toolbar is answered with the state";
    case "AnswerLands":
      return "that answer reaches the toolbar";
    case "WindowCatchesUp":
      return "the window catches up";
    case "YouReloadWindow":
      return "you reload the window";
    case "Ended":
      return "nothing more happens";
    default:
      return action;
  }
};
