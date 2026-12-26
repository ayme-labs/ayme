import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "./aymeCommand";

// The line a Session's failure of Page Object Code ends with, through the
// real compiler and the Session's own build: a decorated base class in a
// file of its own, whose line the compiled JavaScript does not keep.

const BASE = `import { ayme } from "@ayme-dev/ayme";

@ayme({
  present: () => {
    throw new ReferenceError("URLPattern is not defined");
  },
})
export abstract class AppPage {
  @ayme.action({ description: "Open the page." })
  open() {}
}
`;

const LOGIN = `import { AppPage } from "./AppPage";

export class LoginPage extends AppPage {}
`;

test("a present predicate that throws in a decorated base class ends its failure with the base class's file and line", async ({
  ayme,
  project,
  baseURL,
}) => {
  await writeFile(join(project, "ayme", "pom", "AppPage.ts"), BASE);
  await writeFile(join(project, "ayme", "pom", "LoginPage.ts"), LOGIN);
  await writeFile(
    join(project, "ayme", "page-objects.ts"),
    'import { LoginPage } from "./pom/LoginPage";\nexport default [LoginPage];\n'
  );

  await ayme("open", `${baseURL}/shop.html`);

  const line = BASE.split("\n").findIndex((text) => text.includes("throw")) + 1;
  expect((await ayme("page-objects")).stdout).toContain(
    `- LoginPage: Error in its present predicate: ReferenceError: URLPattern is not defined. (ayme/pom/AppPage.ts:${line})`
  );
});
