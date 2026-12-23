import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

const rootOf = (self: AppComponent) => self.root;

@ayme({ root: rootOf })
export abstract class AppComponent {
  constructor(readonly root: Locator) {}
}
