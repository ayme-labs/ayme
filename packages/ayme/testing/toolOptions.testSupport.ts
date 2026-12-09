/** Test support: the options the Goal Loop would offer now. */
import { buildToolOptions } from "../src/goal-loop/application";

export async function toolOptionsOf() {
  return buildToolOptions();
}
