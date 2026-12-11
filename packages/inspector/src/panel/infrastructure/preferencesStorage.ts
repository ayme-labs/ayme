import {
  decodePreferences,
  defaultPreferences,
  type Preferences,
} from "../domain/preferences";

/** Browser storage is per origin, so the preferences are per site. */
export const preferencesKey = "ayme-inspector:preferences";

/**
 * Reads the stored preferences. Each value that is missing or malformed falls
 * back to its default. With nothing stored, or storage unreadable, the
 * defaults hold, in `layout` when one is given.
 */
export function readPreferences(
  storage: Storage | undefined,
  layout = defaultPreferences.layout
): Preferences {
  try {
    const text = storage?.getItem(preferencesKey);
    if (text) return decodePreferences(JSON.parse(text));
  } catch {
    // Unreadable: as on a first visit.
  }
  return { ...defaultPreferences, layout };
}

/** Stores the preferences. Without usable storage, they last for the page. */
export function writePreferences(
  storage: Storage | undefined,
  preferences: Preferences
) {
  try {
    storage?.setItem(preferencesKey, JSON.stringify(preferences));
  } catch {
    // Storage is full, blocked or gone: keep the preferences in memory only.
  }
}

/** The page's storage, or nothing when the browser denies access to it. */
export function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
