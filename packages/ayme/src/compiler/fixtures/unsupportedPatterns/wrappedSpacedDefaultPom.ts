import { ayme } from "@ayme-dev/ayme";

@ayme
export class WrappedSpacedDefaultPom {
  @ayme.action
  createProject({
    projectTitle = "two  spaces",
    ...customFields
  }: {
    projectTitle?: string;
    [customField: string]: string | undefined;
  }) {
    return { projectTitle, customFields };
  }
}
