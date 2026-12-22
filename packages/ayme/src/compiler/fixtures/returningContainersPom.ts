import { ayme } from "@ayme-dev/ayme";

@ayme
export class ReturningContainersPom {
  @ayme.action
  async list(): Promise<RowPom[]> {
    return [];
  }

  @ayme.action
  readonlyList(): readonly RowPom[] {
    return [];
  }

  @ayme.action
  genericList(): Array<RowPom> {
    return [];
  }

  @ayme.action
  nestedList(): RowPom[][] {
    return [];
  }

  @ayme.action
  async pair(): Promise<[RowPom, DialogPom]> {
    return [new RowPom(), new DialogPom()];
  }

  @ayme.action
  async restPair(): Promise<readonly [string, first?: RowPom, ...DialogPom[]]> {
    return ["none"];
  }

  @ayme.action
  async maybeList(): Promise<RowPom[] | undefined> {
    return undefined;
  }

  @ayme.action
  async listOfMaybe(): Promise<(RowPom | undefined)[]> {
    return [];
  }

  @ayme.action
  async listOrDialog(): Promise<RowPom[] | DialogPom> {
    return [];
  }

  @ayme.action
  async oneOrList(): Promise<RowPom | RowPom[]> {
    return [];
  }

  @ayme.action
  async names(): Promise<string[]> {
    return [];
  }

  @ayme.action
  empty(): [] {
    return [];
  }
}

@ayme
export class RowPom {}

@ayme
export class DialogPom {}
