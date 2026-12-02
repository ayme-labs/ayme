import config from "@ayme-dev/eslint-config/base";
import react from "@ayme-dev/eslint-config/react";

export default [
  ...config,
  // Only the app renders React. The Playwright fixtures in tests/ call their
  // `use` argument, which the Rules of Hooks would read as React's use().
  ...react.map((entry) => ({ ...entry, files: ["app/**"] })),
];
