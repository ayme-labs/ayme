import type { ThemePreference } from "@ayme-dev/recorder/contract";

/** Whether the window and the toolbar are dark: chosen, or the system's when nothing else
 * was chosen. */
export const isDark = (preference: ThemePreference, systemDark: boolean) =>
  preference === "dark" || (preference === "system" && systemDark);

/** A choice as it was stored; the system's when none, or none known. */
export const storedTheme = (stored: string | null): ThemePreference =>
  stored === "light" || stored === "dark" ? stored : "system";
