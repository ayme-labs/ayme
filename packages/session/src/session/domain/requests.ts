import type { InspectorRequest } from "./inspector";
import type { PageObjectCodeFailure } from "./listing";

type Nothing = Readonly<Record<never, never>>;

/**
 * What a Caller asks a Session. Each kind is one key, so a later kind is one
 * more member.
 */
export type SessionRequest =
  /** `ayme close`: ends the Session, and closes a browser ayme opened. */
  | { readonly stop: Nothing }
  /** `ayme detach`: ends a Session on a joined browser, which keeps
   * running. */
  | { readonly detach: Nothing }
  /** `ayme page-objects`: the Page Object Tree of the Tab. */
  | { readonly pageObjects: OnTab }
  /** `ayme tools`: every Page Object Tool of the Tab, with its parameters. */
  | { readonly tools: OnTab }
  /** `ayme call`: a Run of the Page Object Tool `tool` with `input`, the
   * tool's input exactly as `ayme tools` prints its parameters. The
   * Page Object Id in `input` chooses the Tab. */
  | {
      readonly call: { readonly tool: string; readonly input: unknown } & OnTab;
    }
  /** SPIKE (recorder Page Objects): a Recorder's read of the Page Object
   * Tree of the Tab, taken at once, outside the Tab's turn. `tab` is the
   * Tab's id or the URL its page shows. */
  | { readonly pageObjectRead: { readonly tab: string } }
  /** SPIKE: how that Tab's tree changed between two of those reads. */
  | {
      readonly pageObjectChanges: {
        readonly tab: string;
        readonly before: string;
        readonly after: string;
      };
    }
  /** `ayme inspect` and the Inspector window. */
  | { readonly inspector: InspectorRequest };

/** The Tab a request names by its id or the URL its page shows, as a
 * listing's first line prints them; without one, the most recently active
 * Tab. */
type OnTab = { readonly tab?: string };

/** What a Session answers: the text a command prints, and the data `--json`
 * prints with it: always on success, on a failure only when it has some,
 * such as the Page Object Code that threw behind a refused call. */
export type SessionAnswer =
  | { readonly ok: true; readonly text: string; readonly data?: unknown }
  | {
      readonly ok: false;
      readonly text: string;
      readonly data?: {
        readonly pageObjectCodeFailures: readonly PageObjectCodeFailure[];
      };
    };

/** How a Session ended: stopped or detached by a Caller, because its
 * browser went away, or before it ever started. */
export type SessionEnd =
  "stopped" | "detached" | "browser gone" | "start failed";
