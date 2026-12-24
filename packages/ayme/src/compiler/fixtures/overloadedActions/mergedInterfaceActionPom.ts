import { ayme } from "@ayme-dev/ayme";

@ayme
export class MergedInterfaceActionPom {
  @ayme.action
  async save(): Promise<void> {}
}

export interface MergedInterfaceActionPom {
  save(): Promise<void>;
}
