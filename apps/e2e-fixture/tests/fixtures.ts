import { test as base } from "e2e";

import { Basket } from "../ayme/pom/Basket";
import { ShopPage } from "../ayme/pom/ShopPage";

/** The Page Objects a Session runs, handed to a test as e2e's guide on Page
 * Objects hands them: the classes are the same files, unchanged. */
export const test = base.extend<{ shop: ShopPage; basket: Basket }>({
  shop: async ({ screen }, use) => use(new ShopPage(screen)),
  basket: async ({ screen }, use) => use(new Basket(screen)),
});
