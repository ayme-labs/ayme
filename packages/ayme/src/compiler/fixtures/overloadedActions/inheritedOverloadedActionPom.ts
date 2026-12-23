import { ayme } from "@ayme-dev/ayme";

@ayme
class SelectableBase {
  select(index: number): Promise<void>;
  select(name: string): Promise<void>;
  @ayme.action
  async select(_target: number | string): Promise<void> {}
}

export class InheritedOverloadedActionPom extends SelectableBase {}
