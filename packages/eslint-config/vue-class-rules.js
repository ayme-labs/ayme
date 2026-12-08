import tseslint from "typescript-eslint";
import vueParser from "vue-eslint-parser";
import { blocking, frozen } from "./class-rules.js";

// Class-name rules for a Vue app's `.vue` templates: the shared class rules,
// with `.vue` files parsed by vue-eslint-parser, which hands the template to
// the rules. TypeScript in `<script lang="ts">` goes to typescript-eslint.
// The design system's settings are left out: the app's components.json names
// its own components and stylesheet.
export default [
  ...blocking,
  ...frozen,
  {
    files: ["**/*.vue"],
    languageOptions: {
      parser: vueParser,
      parserOptions: { parser: tseslint.parser },
    },
    // The type checker reports undefined names, as typescript-eslint advises
    // for TypeScript files; without browser globals configured, the rule
    // flags `document` and `HTMLElement`.
    rules: { "no-undef": "off" },
  },
];
