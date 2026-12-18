import type { AymeOptions } from "@ayme-dev/ayme";

import { AccountPage } from "./pom/AccountPage";
import { Basket } from "./pom/Basket";
import { DialogPage } from "./pom/DialogPage";
import { NewProjectDialog } from "./pom/NewProjectDialog";
import { ProjectsPage } from "./pom/ProjectsPage";
import { ShopPage } from "./pom/ShopPage";
import { SignInPage } from "./pom/SignInPage";
import { TabsPage } from "./pom/TabsPage";

/** The Page Objects a Session of the `ayme` command runs on the fixture's
 * pages, `shop.html`, `sign-in.html`, `account.html`, `tabs.html`,
 * `dialogs.html` and `projects.html`. */
export default [
  ShopPage,
  Basket,
  SignInPage,
  AccountPage,
  TabsPage,
  DialogPage,
  ProjectsPage,
  NewProjectDialog,
] satisfies AymeOptions["pageObjects"];
