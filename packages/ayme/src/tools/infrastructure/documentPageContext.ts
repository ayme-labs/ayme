// The browser runtime's Page Object definitions, for the Inspector.
import { renderPomDefinitions } from "../../page-objects/domain";
import { getPomDefinitions } from "../../page-objects/infrastructure";

/**
 * The POM definitions for `names` (every known one when empty), as text.
 * Captures no page state.
 */
export function getPomDefinitionText(...names: readonly string[]): string {
  return renderPomDefinitions(getPomDefinitions(...names).definitions);
}
