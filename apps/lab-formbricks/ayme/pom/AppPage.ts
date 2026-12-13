import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";

// URLPattern is not a global in Node before 24, and a Session runs this in Node.
const onPage = (self: AppPage) => {
  const want = self.path.split("/");
  const have = new URL(self.page.url()).pathname.split("/");
  return (
    want.length === have.length &&
    want.every((part, i) =>
      part.startsWith(":") ? have[i] !== "" : part === have[i]
    )
  );
};

/** A Formbricks page, present while the browser is on its path. */
@ayme({ present: onPage })
export abstract class AppPage {
  /** The page's path with `:name` segments, such as `/workspaces/:workspaceId/surveys`. */
  abstract readonly path: string;

  constructor(readonly page: Page) {}
}
