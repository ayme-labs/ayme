// SPIKE (one window), do not merge: the Recorder in a Session's Inspector
// window. The region below the page lists the recording's steps and the
// Session's Runs together.
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useRecorderLink } from "../activity/infrastructure";
import { Activity, useRecording } from "../activity/presentation";
import { OneWindowContext, type OneWindow } from "./oneWindowContext";

export function OneWindowProvider({ children }: { children: ReactNode }) {
  const recording = useRecording(useRecorderLink());
  const [maximized, setMaximized] = useState(false);

  // The window's keys, while no text field has them: R records, stops or
  // goes on, A asserts visibility and Escape leaves it, Ctrl or Cmd with
  // Enter finishes, and E gives Activity the window.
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
          done(() => setMaximized((was) => !was));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [primary, controls, send, live]);

  const value = useMemo(
    (): OneWindow => ({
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
    }),
    [maximized, recording]
  );

  return (
    <OneWindowContext.Provider value={value}>
      {children}
    </OneWindowContext.Provider>
  );
}
