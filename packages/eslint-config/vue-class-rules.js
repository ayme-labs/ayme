import tseslint from "typescript-eslint";
import vue from "eslint-plugin-vue";
import vueParser from "vue-eslint-parser";
import { blocking, frozen, restyle } from "./class-rules.js";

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
    // ESLint reads disable comments from script only; this processor and
    // rule apply the template's <!-- eslint-disable-next-line --> comments.
    // A rule reports on the class attribute's line, so such a comment works
    // only where that line follows it.
    plugins: { vue },
    processor: "vue/vue",
    rules: {
      // The type checker reports undefined names, as typescript-eslint
      // advises for TypeScript files; without browser globals configured,
      // the rule flags `document` and `HTMLElement`.
      "no-undef": "off",
      "vue/comment-directive": [
        "error",
        { reportUnusedDisableDirectives: true },
      ],
      // A card title takes its heading level's size, and shadcn-vue's
      // CardTitle has one size in a copied folder that is not rewritten.
      "shadcn/no-restyle": [
        "error",
        {
          ...restyle,
          contracts: [
            { pattern: "^CardTitle$", allow: ["layout", "typography"] },
          ],
        },
      ],
    },
  },
];
