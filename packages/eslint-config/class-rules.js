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

// Placing a component, such as its margin and width, is the call site's.
export const restyle = { allow: ["layout"] };

// Rules whose exceptions are many enough to need a reason each: an
// eslint-disable-next-line comment that states it, or an allow-list entry
// here once the same one recurs.
export const frozen = [
  {
    rules: {
      "shadcn/no-restyle": ["error", restyle],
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
