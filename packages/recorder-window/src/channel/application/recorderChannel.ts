import type {
  CommandResult,
  RecorderCommand,
  RecorderUpdate,
  ThemePreference,
} from "@ayme-dev/recorder/contract";

/** What the window's and the toolbar's channel to the recorder share. */
export type RecorderChannel = {
  send(command: RecorderCommand): Promise<CommandResult>;
  /** Calls the listener with the full state first, then with each change.
   * Returns "unsubscribe". */
  subscribe(listener: (update: RecorderUpdate) => void): () => void;
};

/** The window's channel, as the window uses it. */
export type WindowChannel = RecorderChannel & {
  /** Has the toolbar on the recorded page show the window's theme. */
  showTheme(theme: ThemePreference): void;
};

/** The in-page toolbar's channel, as the toolbar uses it. */
export type ToolbarChannel = RecorderChannel & {
  /** Calls the listener with the window's theme when it is another than
   * "system", then with each change. Returns "unsubscribe". */
  subscribeToTheme(listener: (theme: ThemePreference) => void): () => void;
};
