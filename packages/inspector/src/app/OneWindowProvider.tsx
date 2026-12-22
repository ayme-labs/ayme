// SPIKE (one window), do not merge: the Recorder in a Session's Inspector
// window, as concept B ("One timeline") or concept A ("Record lens"), with
// a switch between them in the header.
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { SegmentedControl } from "@ayme-dev/design-system/components/segmented-control";

import {
  Activity,
  useRecording,
  type Recording,
} from "../activity/presentation";
import { useRecorderLink } from "../activity/infrastructure";
import { RecordingPill, RecordPaneView, StepOutline } from "../activity/view";
import {
  OneWindowContext,
  type OneWindow,
  type OneWindowConcept,
} from "./oneWindowContext";

const CONCEPT_KEY = "ayme-inspector:spike-concept";

/** The concept the address asks for (`?concept=lens`), or the one chosen
 * last in this browser, or B. */
function firstConcept(): OneWindowConcept {
  const read = (value: string | null): OneWindowConcept | undefined =>
    value === "lens" || value === "timeline" ? value : undefined;
  try {
    return (
      read(new URLSearchParams(location.search).get("concept")) ??
      read(localStorage.getItem(CONCEPT_KEY)) ??
      "timeline"
    );
  } catch {
    // Storage can be blocked: the window works without it.
    return "timeline";
  }
}

/** The steps of the recording that are kept. */
const stepCount = ({ state }: Recording) =>
  (state?.visits ?? [])
    .flatMap((visit) => visit.entries)
    .filter((entry) => entry.kind === "interaction" && !entry.discarded).length;

export function OneWindowProvider({ children }: { children: ReactNode }) {
  const recording = useRecording(useRecorderLink());
  const [concept, setConcept] = useState(firstConcept);
  const [maximized, setMaximized] = useState(false);
  const choose = (next: OneWindowConcept) => {
    setConcept(next);
    try {
      localStorage.setItem(CONCEPT_KEY, next);
    } catch {
      // Not kept for the next visit, which starts on B.
    }
  };

  // The window's keys, while no text field has them: R records, stops or
  // goes on, A asserts visibility and Escape leaves it, Ctrl or Cmd with
  // Enter finishes, and in concept B, E gives Activity the window.
  const { primary, controls, send, live } = recording;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.composedPath()[0];
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      )
        return;
      const done = (act: () => void) => {
        event.preventDefault();
        act();
      };
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        const { finish } = controls;
        if (live && finish?.enabled) done(() => send(finish.command));
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const { assert } = controls;
      switch (event.key.toLowerCase()) {
        case "r":
          if (primary.enabled) done(primary.press);
          return;
        case "a":
          if (live && assert?.enabled) done(() => send(assert.command));
          return;
        case "escape":
          if (live && assert?.pressed) done(() => send(assert.command));
          return;
        case "e":
          if (concept === "timeline") done(() => setMaximized((was) => !was));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [primary, controls, send, live, concept]);

  const value = useMemo((): OneWindow => {
    const paused = primary.type === "continue";
    const header: OneWindow["header"] = ({ toRecordLens }) => (
      <>
        {concept === "lens" && live && primary.type !== "record" && (
          <RecordingPill
            paused={paused}
            steps={stepCount(recording)}
            onClick={toRecordLens}
          />
        )}
        <SegmentedControl
          aria-label="Spike: which concept the window shows"
          value={concept}
          onValueChange={choose}
          options={[
            { value: "timeline", label: "One timeline" },
            { value: "lens", label: "Record lens" },
          ]}
        />
      </>
    );
    if (concept === "lens")
      return {
        concept,
        header,
        maximized: false,
        lens: {
          tree: <StepOutline state={recording.state} />,
          pane: (
            <RecordPaneView
              state={recording.state}
              controls={recording.controls}
              primary={recording.primary}
              status={recording.status}
              failed={recording.failed}
              onCommand={recording.send}
              onAsk={recording.ask}
            />
          ),
        },
      };
    return {
      concept,
      header,
      maximized,
      region: ({ onPickClass, ...input }) => (
        <Activity
          {...input}
          recording={recording}
          maximized={maximized}
          onMaximizedChange={setMaximized}
          onPickClass={(className) => {
            setMaximized(false);
            onPickClass(className);
          }}
        />
      ),
    };
  }, [concept, maximized, recording, live, primary.type]);

  return (
    <OneWindowContext.Provider value={value}>
      {children}
    </OneWindowContext.Provider>
  );
}
