import reactHooks from "eslint-plugin-react-hooks";

// For the workspaces that render React. The plugin's recommended preset also
// brings the React Compiler's rules; they stay off because ayme doesn't build
// with the compiler, and on the Inspector most of what they flagged was
// deliberate (a ref inside a hook's returned object, focus read during
// render, state adjusted when a prop changes).
export default [
  {
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
];
