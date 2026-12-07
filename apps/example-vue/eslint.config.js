import config from "@ayme-dev/eslint-config/base";
import vueClassRules from "@ayme-dev/eslint-config/vue-class-rules";

export default [
  ...config,
  ...vueClassRules,
  {
    // The shadcn-vue components copied in by `shadcn-vue add`: upstream code
    // that is not rewritten to fit ayme's style rules. Unknown classes stay
    // an error, since those render nothing.
    files: ["src/components/ui/**"],
    rules: {
      "shadcn/no-restyle": "off",
      "shadcn/no-arbitrary-values": "off",
      "shadcn/no-inline-styles": "off",
      "shadcn/no-raw-colors": "off",
      "shadcn/require-static-classes": "off",
    },
  },
  { ignores: ["dist-without-ayme/**"] },
];
