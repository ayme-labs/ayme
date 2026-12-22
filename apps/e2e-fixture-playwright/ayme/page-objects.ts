import type { AymeOptions } from "@ayme-dev/ayme";

import { Basket } from "./pom/Basket";
import { ShopPage } from "./pom/ShopPage";

/** The Page Objects of the shop, written for Playwright: the twin of those in
 * e2e-fixture, to measure the two on one page. */
export default [ShopPage, Basket] satisfies AymeOptions["pageObjects"];
