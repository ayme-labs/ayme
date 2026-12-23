// The Page Object compiler, for Node: a Session of the `ayme` command and the
// playground's Vite plugin compile Page Object Models with it. Part of a Page
// Object Model's metadata, such as which methods are actions and their
// parameters' types, exists only in TypeScript, which compilation to
// JavaScript erases. So it is derived at build time and carried in the built
// code: not by reflection at run time, which would ship the TypeScript
// compiler to the browser, nor in companion files generated into the
// consumer's repository, which would add a setup step for every consumer. No
// browser entry reaches it. The compiler only derives: binding the metadata to
// live Page Objects, and how long they live, belong to the runtime's registry,
// so both share one compiler and activation can change without touching them.
export { createPomCompiler, PomCompileError } from "./compiler/index";
export type {
  CompiledPom,
  PomCompileOptions,
  PomCompiler,
  PomCompilerOptions,
  PomDiagnostic,
} from "./compiler/index";
