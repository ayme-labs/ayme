import config from "@ayme-dev/eslint-config/base";
import react from "@ayme-dev/eslint-config/react";
import classRules from "@ayme-dev/eslint-config/class-rules";

export default [...config, ...react, ...classRules];
