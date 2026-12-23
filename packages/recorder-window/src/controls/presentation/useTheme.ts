import type { ThemePreference } from "@ayme-dev/recorder/contract";
import { useCallback, useState, useSyncExternalStore } from "react";

import { isDark, storedTheme } from "../domain/theme";

const darkScheme = "(prefers-color-scheme: dark)";
/** Where the window keeps the person's choice, in this browser only. */
const STORAGE_KEY = "ayme-recorder-theme";

const subscribeToScheme = (onChange: () => void) => {
  const query = matchMedia(darkScheme);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const systemIsDark = () => matchMedia(darkScheme).matches;

/** Whether a theme is dark now: the system's scheme is followed live. */
export const useDark = (preference: ThemePreference) =>
  isDark(preference, useSyncExternalStore(subscribeToScheme, systemIsDark));

function readStored(): ThemePreference {
  try {
    return storedTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    // Storage that cannot be read keeps nothing: the system's scheme.
    return "system";
  }
}

/**
 * The window's theme: the person's choice, kept in this browser, and
 * whether the window is dark, which follows the system's scheme live while
 * the choice is "system".
 */
export function useTheme() {
  const [preference, setPreference] = useState(readStored);
  const choose = useCallback((next: ThemePreference) => {
    setPreference(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // A choice that cannot be stored lasts until the window reloads.
    }
  }, []);
  return { preference, choose, dark: useDark(preference) };
}
