import { ayme } from "@ayme-dev/ayme";

@ayme
export class WrappedArrayPropertyPatternPom {
  @ayme.action
  countProjects({
    length: numberOfProjects,
    at: projectAtThatPosition,
  }: string[]) {
    return projectAtThatPosition(numberOfProjects - 1);
  }
}
