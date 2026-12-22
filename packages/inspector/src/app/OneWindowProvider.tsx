// SPIKE (one window), do not merge: the Recorder in a Session's Inspector
// window. The region below the page lists the recordings' steps and the
// Session's Runs together.
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { DEFAULT_SETTINGS, type ActivitySettings } from "../activity/domain";
import { useRecorderLink } from "../activity/infrastructure";
import { Activity, useRecording } from "../activity/presentation";
import { OneWindowContext, type OneWindow } from "./oneWindowContext";

/** Where the spike's variations are kept for a reload of the window. */
const SETTINGS_KEY = "ayme-inspector:spike-settings";

function storedSettings(): ActivitySettings {
  try {
    return {
      ...DEFAULT_SETTINGS,
      ...(JSON.parse(
        sessionStorage.getItem(SETTINGS_KEY) ?? "{}"
      ) as Partial<ActivitySettings>),
    };
  } catch {
    // Storage can be blocked: the window starts with the defaults.
    return DEFAULT_SETTINGS;
  }
}

export function OneWindowProvider({ children }: { children: ReactNode }) {
  const recording = useRecording(useRecorderLink());
  const [settings, setSettings] = useState(storedSettings);
  // What the person chose for the region's room, and the phase they chose
  // it in: the choice holds until a recording starts or ends.
  const { primary, controls, send, live } = recording;
  const recordingNow = live && primary.type !== "record";
  const [choice, setChoice] = useState<{
    maximized: boolean;
    recording: boolean;
  } | null>(null);
  const chosen = choice?.recording === recordingNow ? choice.maximized : null;

  useEffect(() => {
    try {
      sessionStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Not kept for a reload.
    }
  }, [settings]);

  const value = useMemo((): OneWindow => {
    const maximized = (hasPageObjects: boolean) =>
      chosen ?? (settings.room === "auto" && (recordingNow || !hasPageObjects));
    const choose = (next: boolean) =>
      setChoice({ maximized: next, recording: recordingNow });
    return {
      maximized,
      region: ({ onPickClass, ...input }) => (
        <Activity
          {...input}
          recording={recording}
          settings={settings}
          onSettingsChange={setSettings}
          maximized={maximized(input.hasPageObjects)}
          onMaximizedChange={choose}
          onPickClass={(className) => {
            choose(false);
            onPickClass(className);
          }}
        />
      ),
    };
  }, [chosen, recording, recordingNow, settings]);

  // The window's keys, while no text field has them: R records, stops or
  // goes on, A asserts visibility and Escape leaves it, and Ctrl or Cmd
  // with Enter finishes. Activity has its own key, E.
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
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [primary, controls, send, live]);

  return (
    <OneWindowContext.Provider value={value}>
      {children}
    </OneWindowContext.Provider>
  );
}
