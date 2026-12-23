import { ayme } from "@ayme-dev/ayme";

@ayme
export class WrappedIndexSignaturePom {
  @ayme.action
  createProject({
    projectTitle,
    ...customFields
  }: {
    projectTitle: string;
    [customField: string]: string;
  }) {
    return { projectTitle, customFields };
  }
}
