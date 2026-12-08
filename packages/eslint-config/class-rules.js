import { plugin as shadcn } from "@shadcn/lint";

// Class-name rules for any Tailwind app. Each package's Tailwind entry, the
// stylesheet under it that imports Tailwind, is what the rules check classes
// against.
export const blocking = [
  {
    plugins: { shadcn },
    rules: {
      "shadcn/no-unknown-classes": "error",
      "shadcn/require-static-classes": "error",
      "shadcn/no-raw-colors": "error",
    },
  },
];

// The blocking rules for the workspaces built on @ayme-dev/design-system.
export default [
  ...blocking,
  {
    settings: {
      shadcn: {
        ui: "@ayme-dev/design-system/components",
        note: "The design system's tokens are in packages/design-system/src/styles/tokens.css.",
      },
    },
  },
];

// Rules that block new code while their existing violations sit in ESLint's
// suppressions file. Every rule is an error: bulk suppressions apply to
// errors only.
export const frozen = [
  {
    rules: {
      "shadcn/no-restyle": ["error", { allow: ["layout"] }],
      // Layout and motion values have no scale to keep to; sizes of type,
      // spacing and colour do, so the rule keeps reporting those.
      "shadcn/no-arbitrary-values": [
        "error",
        {
          allow: [
            "transition",
            "grid-cols",
            "grid-rows",
            "shrink",
            "scale",
            "shadow",
            "max-w-[*%]",
            "h-[calc(*)]",
            "min-h-[1lh]",
            "rounded-[inherit]",
          ],
        },
      ],
      "shadcn/no-inline-styles": "error",
    },
  },
];
