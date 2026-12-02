import config from "@ayme-dev/eslint-config/base";
import react from "@ayme-dev/eslint-config/react";

export default [
  ...config,
  // The React fixture is a quickstart app; the build tests compile it but
  // never render it, so only lint catches a hook misused there.
  ...react.map((entry) => ({
    ...entry,
    files: ["src/__tests__/fixtures/withoutAymeReact/**"],
  })),
];
