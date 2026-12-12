import config from "@ayme-dev/eslint-config/base";
import { blocking, frozen } from "@ayme-dev/eslint-config/class-rules";
import tseslint from "typescript-eslint";
import vueParser from "vue-eslint-parser";

export default [
  ...config,
  // The shared class rules on the `.vue` templates too, which
  // vue-eslint-parser hands them, with TypeScript in `<script lang="ts">`
  // going to typescript-eslint. The design system's settings are left out:
  // components.json names the app's own components and stylesheet.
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
  {
    // The shadcn-vue components copied in by `shadcn-vue add`: upstream code
    // that is not rewritten to fit ayme's style rules. Unknown classes and
    // colours stay errors, since those render nothing.
    files: ["src/components/ui/**"],
    rules: {
      "shadcn/no-restyle": "off",
      "shadcn/no-arbitrary-values": "off",
      "shadcn/no-inline-styles": "off",
      "shadcn/require-static-classes": "off",
    },
  },
];
