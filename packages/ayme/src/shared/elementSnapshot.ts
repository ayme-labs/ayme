/**
 * An element a declared child resolves to, by its Structural Ref: Playwright's
 * aria snapshot of it, those of the elements inside it to leave out, and those
 * of the elements inside these to keep.
 */
export type ElementSnapshot = {
  ref: string;
  yaml: string;
  leftOut: readonly string[];
  kept: readonly string[];
};
