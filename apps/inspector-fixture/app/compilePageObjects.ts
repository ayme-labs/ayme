import { createPomCompiler } from "@ayme-dev/ayme/compiler";
import type { Plugin } from "vite";

/**
 * Compiles and registers each Page Object Model the pages import, with
 * ayme's Page Object compiler, so their tools exist in the page.
 */
export function compilePageObjects(): Plugin {
  const compiler = createPomCompiler();
  return {
    name: "compile-page-objects",
    enforce: "pre",
    config: () => ({
      // The compiled module keeps its decorators for Vite to lower, as
      // TypeScript's `experimentalDecorators` reads them.
      oxc: { decorator: { legacy: true } },
      // Page Object Models import its types; nothing of it runs in a page.
      optimizeDeps: { exclude: ["@playwright/test"] },
    }),
    // The compiler keeps a Program per tsconfig until told its inputs may
    // have changed (ADR-0036).
    buildEnd: () => compiler.invalidate(),
    watchChange: () => compiler.invalidate(),
    transform: {
      filter: { id: /\.ts$/ },
      handler(code, id) {
        const compiled = compiler.compile(id, code, { emit: "ts" });
        return compiled && { code: compiled.code, map: null };
      },
    },
  };
}
