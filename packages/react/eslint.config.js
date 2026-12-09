import config from "@ayme-dev/eslint-config/base";
import react from "@ayme-dev/eslint-config/react";
import { noPageWatching } from "@ayme-dev/eslint-config/watching";

export default [...config, ...react, ...noPageWatching()];
