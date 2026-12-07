import config from "@ayme-dev/eslint-config/base";
import react from "@ayme-dev/eslint-config/react";
import classRules, { frozen } from "@ayme-dev/eslint-config/class-rules";

export default [
  ...config,
  ...react,
  ...classRules,
  ...frozen,
  {
    // The components, where styling is defined. The plugin also misreads
    // react-resizable-panels' Separator here as the design system's.
    files: ["src/components/**"],
    rules: { "shadcn/no-restyle": "off" },
  },
];
