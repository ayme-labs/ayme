import { ayme } from "@ayme-dev/ayme";

import { AppPage } from "./base";

@ayme({
  present: async () => {
    await Promise.resolve();
    throw new Error("The page is not ready.");
  },
})
export class LoginPage extends AppPage {
  @ayme.action({ description: "Sign in." })
  signIn() {}
}
