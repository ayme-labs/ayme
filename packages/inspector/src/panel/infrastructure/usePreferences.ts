import { useCallback, useEffect, useMemo, useState } from "react";

import {
  defaultPreferences,
  type Layout,
  type Preferences,
} from "../domain/preferences";
import {
  browserStorage,
  readPreferences,
  writePreferences,
} from "./preferencesStorage";

/**
 * The panel's preferences, read from this site's storage once and written
 * back on every change. Until the person chooses a layout, the panel sits in
 * `layout`, which is never stored.
 */
export function usePreferences(layout: Layout = defaultPreferences.layout) {
  const [storage] = useState(browserStorage);
  const [stored, setStored] = useState(() => readPreferences(storage));
  useEffect(() => {
    writePreferences(storage, stored);
  }, [storage, stored]);
  const update = useCallback(
    (patch: Partial<Preferences>) =>
      setStored((current) => ({ ...current, ...patch })),
    []
  );
  const preferences = useMemo(
    (): Preferences => ({ ...stored, layout: stored.layout ?? layout }),
    [stored, layout]
  );
  return [preferences, update] as const;
}
