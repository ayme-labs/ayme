// What an action answers.

import type { JsonValue } from "../../shared";

export type ActionResult = {
  result?: JsonValue;
  /** What the action returned as text, in place of `result`, when it is not JSON. */
  resultText?: string;
  settled: boolean;
  /** The URL a full page load started for; a redirect target is not known yet. */
  loading?: string;
};
