import { ayme } from "@ayme-dev/ayme";

@ayme
export class UnmarkedOverloadPom {
  select(index: number): void;
  select(name: string): void;
  select(_target: number | string) {}

  private pick(index: number): void;
  private pick(name: string): void;
  @ayme.action
  private pick(_target: number | string) {}

  static save(index: number): void;
  static save(name: string): void;
  static save(_target: number | string) {}

  // Its static namesake's overloads are not its own.
  @ayme.action
  save() {}
}
