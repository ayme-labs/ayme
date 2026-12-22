import config from "@ayme-dev/eslint-config/base";

export default [
  ...config,
  {
    // SPIKE (recorder Page Objects): a plain Node script, which also hands
    // functions to the page.
    files: ["spike/**/*.mjs"],
    languageOptions: {
      globals: Object.fromEntries(
        [
          "process",
          "console",
          "setTimeout",
          "performance",
          "window",
          "URL",
          "addEventListener",
        ].map((name) => [name, "readonly"])
      ),
    },
  },
];
