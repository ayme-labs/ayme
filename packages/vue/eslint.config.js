import config from "@ayme-dev/eslint-config/base";
import { noPageWatching } from "@ayme-dev/eslint-config/watching";

export default [...config, ...noPageWatching()];
