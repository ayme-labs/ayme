import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";
import { noLayer } from "./noLayer";

const rootOf = (self: AppComponent) => self.root;
const clear = (self: AppComponent) => noLayer(self.root.page());

@ayme({ root: rootOf, available: clear })
export abstract class AppComponent {
  constructor(readonly root: Locator) {}
}
