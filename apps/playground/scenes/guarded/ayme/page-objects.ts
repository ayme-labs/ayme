import type { AymeOptions } from "@ayme-dev/ayme";

import { ListPage } from "./pom/ListPage";
import { QuickAdd } from "./pom/QuickAdd";

export default [ListPage, QuickAdd] satisfies AymeOptions["pageObjects"];
