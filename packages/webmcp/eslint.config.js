import config from "@ayme-dev/eslint-config/base";
import { noPageWatching } from "@ayme-dev/eslint-config/watching";

export default [
  ...config,
  // driver.ts is the one file that reads the page: it waits for the page's
  // WebMCP driver to appear.
  ...noPageWatching({ ignores: ["src/driver.ts"] }),
];
