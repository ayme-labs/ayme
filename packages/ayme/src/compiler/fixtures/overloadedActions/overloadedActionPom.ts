import { ayme } from "@ayme-dev/ayme";

@ayme
export class OverloadedActionPom {
  select(index: number): Promise<void>;
  select(name: string): Promise<void>;
  @ayme.action
  async select(_target: number | string): Promise<void> {}

  @ayme.action
  async plain(): Promise<void> {}
}
