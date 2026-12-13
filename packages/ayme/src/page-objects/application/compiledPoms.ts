import type { Page } from "@playwright/test";
import { declaresRoot } from "../domain/rawPageObjectCode";
import type { PomComponentManifest, PomManifest } from "../../shared";
import { RuntimeStateError } from "../../shared";

export type PageObjectConstructor<T extends object = object> = new (
  page: Page
) => T;

// The manifest the build compiled for each Page Object class. The build
// plugin's generated code registers it when the class's module is imported,
// before any runtime session exists.
const compiledPoms = new WeakMap<object, PomManifest>();

// Root declarations are known before any instances exist, even for empty
// collections. An HMR replacement updates the same compiled declaration.
const compiledRoots = new Map<string, boolean>();
// The declarations of one load of Page Object modules: what registers in one
// synchronous turn, as evaluating a built bundle does. The compiler registers
// a file's classes in the order it declares them, so a class can register
// before a class it reaches.
let loading: Map<string, boolean> | undefined;
// The load each class registered in, which a later load, such as a rebuild a
// Session has not checked yet or has refused, leaves as it was.
const loadOf = new WeakMap<object, ReadonlyMap<string, boolean>>();
const declarationKey = (manifest: PomComponentManifest) =>
  JSON.stringify([manifest.file, manifest.className]);

/** Whether `manifest`'s class declares a root, as `PomClass`, which reaches
 * it, was compiled with: in `PomClass`'s load, or else the newest
 * declaration, such as that of a module evaluated in an earlier turn. */
export function compiledRootDeclared(
  PomClass: object,
  manifest: PomComponentManifest
): boolean | undefined {
  const key = declarationKey(manifest);
  return loadOf.get(PomClass)?.get(key) ?? compiledRoots.get(key);
}

/** The load of this turn. */
function currentLoad(): Map<string, boolean> {
  if (loading) return loading;
  const load = new Map<string, boolean>();
  loading = load;
  void Promise.resolve().then(() => (loading = undefined));
  return load;
}

export function registerCompiledPom(PomClass: object, manifest: PomManifest) {
  const key = declarationKey(manifest);
  const rooted = declaresRoot(PomClass);
  const load = currentLoad();
  compiledPoms.set(PomClass, manifest);
  load.set(key, rooted);
  compiledRoots.set(key, rooted);
  loadOf.set(PomClass, load);
}

/** Package-internal: the manifest the build compiled for `PomClass`. */
export function compiledManifestOf(PomClass: object): PomManifest {
  const manifest = compiledPoms.get(PomClass);
  if (!manifest) throw uncompiledPageObjectError(PomClass);
  return manifest;
}

function uncompiledPageObjectError(PomClass: object) {
  // A static `name` can be overridden with any value.
  const { name } = PomClass as { name: unknown };
  const label =
    typeof name === "string" && name ? name : "An anonymous page object class";
  return new RuntimeStateError(
    `${label} has no compiler-derived ayme metadata.`
  );
}
