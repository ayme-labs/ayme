// What an action answers.

import type { JsonValue } from "../../shared";

export type ActionResult = {
  result?: JsonValue;
  /** Why what the action returned is not in `result`, in a sentence. */
  resultNotShown?: string;
  settled: boolean;
  /** The URL a full page load started for; a redirect target is not known yet. */
  loading?: string;
};
