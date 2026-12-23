import type { ThemePreference } from "@ayme-dev/recorder/contract";
import { useEffect, useState } from "react";

import type { ToolbarChannel } from "../application/recorderChannel";

/** The theme the recorder's window is on, as the toolbar hears it; the
 * system's until it has heard of another. */
export function useWindowTheme(channel: ToolbarChannel): ThemePreference {
  const [theme, setTheme] = useState<ThemePreference>("system");
  useEffect(
    () => channel.subscribeToTheme(setTheme),
    // Stryker disable next-line ArrayDeclaration: a toolbar keeps its one channel while it is mounted
    [channel]
  );
  return theme;
}
