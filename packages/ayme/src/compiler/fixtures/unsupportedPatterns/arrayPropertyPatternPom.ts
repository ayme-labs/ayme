import { ayme } from "@ayme-dev/ayme";

@ayme
export class ArrayPropertyPatternPom {
  @ayme.action
  count({ length }: string[]) {
    return length;
  }
}
