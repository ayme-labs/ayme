import config from "@ayme-dev/eslint-config/base";
import react from "@ayme-dev/eslint-config/react";

export default [
  ...config,
  ...react,
  {
    ignores: [
      ".next/**",
      ".next-dev/**",
      ".next-without-ayme/**",
      "next-env.d.ts",
    ],
  },
];
