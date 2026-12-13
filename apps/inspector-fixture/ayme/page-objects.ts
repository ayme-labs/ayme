import type { AymeOptions } from "@ayme-dev/ayme";

import { ListPage } from "./pom/ListPage";
import { TodoPage } from "./pom/TodoPage";

/** The Page Objects the tests' Session runs: the list app's, on `/`, and the
 * to-do list's, on `/models.html`. */
export default [ListPage, TodoPage] satisfies AymeOptions["pageObjects"];
