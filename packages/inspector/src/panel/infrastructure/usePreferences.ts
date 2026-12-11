import { useCallback, useEffect, useState } from "react";

import type { Layout, Preferences } from "../domain/preferences";
import {
  browserStorage,
  readPreferences,
  writePreferences,
} from "./preferencesStorage";

/**
 * The panel's preferences, read from this site's storage once and written
 * back on every change; in `layout` until the site stores any.
 */
export function usePreferences(layout?: Layout) {
  const [storage] = useState(browserStorage);
  const [preferences, setPreferences] = useState(() =>
    readPreferences(storage, layout)
  );
  useEffect(() => {
    writePreferences(storage, preferences);
  }, [storage, preferences]);
  const update = useCallback(
    (patch: Partial<Preferences>) =>
      setPreferences((current) => ({ ...current, ...patch })),
    []
  );
  return [preferences, update] as const;
}
