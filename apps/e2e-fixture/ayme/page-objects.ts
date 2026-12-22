import type { AymeOptions } from "@ayme-dev/ayme";

import { Basket } from "./pom/Basket";
import { ShopPage } from "./pom/ShopPage";

/** The Page Objects of the shop, written for e2e: a Session runs them, and
 * so do the tests in `tests/`. */
export default [ShopPage, Basket] satisfies AymeOptions["pageObjects"];
