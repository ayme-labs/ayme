import { plugin as shadcn } from "@shadcn/lint";

// Class-name rules for the workspaces built on @ayme-dev/design-system.
// Each package's Tailwind entry, the stylesheet under it that imports
// Tailwind, is what the rules check classes against.
export default [
  {
    plugins: { shadcn },
    settings: {
      shadcn: {
        ui: "@ayme-dev/design-system/components",
        note: "The design system's tokens are in packages/design-system/src/styles/tokens.css.",
      },
    },
    rules: {
      "shadcn/no-unknown-classes": "error",
      "shadcn/require-static-classes": "error",
      "shadcn/no-raw-colors": "error",
    },
  },
];
