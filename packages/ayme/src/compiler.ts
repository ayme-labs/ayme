// The Page Object compiler, for Node: the bundler integrations and a Session
// compile Page Object Models with it. A Page Object Model's metadata comes
// from its TypeScript types, which do not survive compilation to JavaScript,
// so it is derived at build time and carried in the built code: not by
// reflection at run time, which would ship the TypeScript compiler to the
// browser, nor in generated files committed to the consumer's repository.
// No browser entry reaches it.
export { createPomCompiler, PomCompileError } from "./compiler/index";
export type {
  CompiledPom,
  PomCompileOptions,
  PomCompiler,
  PomCompilerOptions,
  PomDiagnostic,
  SkippedPomMethod,
} from "./compiler/index";
