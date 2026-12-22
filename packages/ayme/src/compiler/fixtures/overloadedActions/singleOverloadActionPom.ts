import { ayme } from "@ayme-dev/ayme";

@ayme
export class SingleOverloadActionPom {
  addTask(input: { title: string; due: string }): Promise<void>;
  @ayme.action({ description: "Adds a task." })
  async addTask(_input: { title: string; due?: string }): Promise<void> {}
}
