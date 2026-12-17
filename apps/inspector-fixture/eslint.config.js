import config from "@ayme-dev/eslint-config/base";

export default [
  ...config,
  {
    // Playwright CLI's run-code reads the file as one function expression,
    // whose init script runs in the page.
    files: ["dogfood/openPanelRoot.js"],
    languageOptions: { globals: { Element: "readonly" } },
    rules: { "@typescript-eslint/no-unused-expressions": "off" },
  },
];
