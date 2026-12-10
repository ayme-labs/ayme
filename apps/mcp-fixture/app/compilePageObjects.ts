import { resolve } from "node:path";
import { createPomCompiler } from "@ayme-dev/ayme/compiler";
import type { Plugin } from "vite";

/**
 * Compiles and registers each Page Object Model the pages import, with
 * ayme's Page Object compiler, so their tools exist in the page.
 */
export function compilePageObjects(): Plugin {
  const compiler = createPomCompiler();
  // The modules compiled from each file the compiler read. Vite keeps an
  // importer's earlier transform when a file it imports changes, so a Page
  // Object would keep the manifest of an edited parameter type.
  const dependants = new Map<string, Set<string>>();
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
    watchChange(file) {
      compiler.invalidate();
      if (this.environment.mode !== "dev") return;
      const { moduleGraph } = this.environment;
      for (const id of dependants.get(resolve(file)) ?? []) {
        const module = moduleGraph.getModuleById(id);
        if (module) moduleGraph.invalidateModule(module);
      }
    },
    transform: {
      filter: { id: /\.ts$/ },
      handler(code, id) {
        const compiled = compiler.compile(id, code, {
          emit: "ts",
          onDependencies: (files) => {
            for (const file of files) {
              // A type-only import never joins Vite's module graph, so
              // nothing else watches its file.
              this.addWatchFile(file);
              dependants.set(file, (dependants.get(file) ?? new Set()).add(id));
            }
          },
        });
        return compiled && { code: compiled.code, map: null };
      },
    },
  };
}
