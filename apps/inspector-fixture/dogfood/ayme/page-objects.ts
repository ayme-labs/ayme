import type { AymeOptions } from "@ayme-dev/ayme";

import { Inspector } from "./pom/Inspector";

/** The Page Objects a dogfooding Session runs on another Session's Inspector
 * window: the Inspector's own. */
export default [Inspector] satisfies AymeOptions["pageObjects"];
