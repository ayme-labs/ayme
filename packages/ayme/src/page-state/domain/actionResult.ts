// What an action answers.

import type { JsonValue } from "../../shared";

export type ActionResult = {
  result?: JsonValue;
  settled: boolean;
  /** The URL a full page load started for; a redirect target is not known yet. */
  loading?: string;
};
