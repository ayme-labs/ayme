import type { Locator } from "@playwright/test";
import { ayme } from "@ayme-dev/ayme";

@ayme({ root: (self: Row) => self.root })
export class Row {
  constructor(readonly root: Locator) {}
}

@ayme
export class OverloadedChildActionPom {
  rows(): Promise<Row[]>;
  rows(name: string): Promise<Row[]>;
  @ayme.action
  @ayme.collection
  async rows(_name?: string): Promise<Row[]> {
    return [];
  }
}
