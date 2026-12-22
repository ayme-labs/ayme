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

/** The Page Object classes one build registered, by file and class name. */
type Declarations = Map<string, object>;

// The classes registered without a build of their own: those of installed
// packages, which a Session leaves out of its bundles, and those of code that
// loads Page Objects without a Session, such as the Playwright entry in a
// test runner. Shared because Node loads an installed package once per
// process, so its classes cannot change during a Session, and code without a
// Session loads one build per process; two builds registered here read each
// other's classes. Out of scope too: two copies of one file in one build,
// such as an older compiled copy the entry imports, register under one key,
// which cannot tell their classes apart; only a key that tells copies apart,
// such as the module's URL, could, and none is built.
const sharedDeclarations: Declarations = new Map();
// The build each class registered with.
const declarationsOf = new WeakMap<object, Declarations>();
// Whether the classes each class reaches declare a root, as first read in its
// own build, so a later registration there cannot change an answer it gave.
// An answer read from the shared classes is not kept, so the build's own
// class answers once it registers, such as one the build imports lazily
// after a candidate's installed copy of it registered.
const rootsRead = new WeakMap<object, Map<string, boolean>>();
const declarationKey = (manifest: PomComponentManifest) =>
  JSON.stringify([manifest.file, manifest.className]);

/** Whether `PomClass` was compiled, as a class without `@ayme` is not. */
export function isCompiledPom(PomClass: object): boolean {
  return compiledPoms.has(PomClass);
}

/** `manifest`'s class, as the compiled `PomClass` reaches it: the one of
 * `PomClass`'s build, or else of the shared classes. Undefined when neither
 * has registered it yet. */
function declaredClass(
  PomClass: object,
  manifest: PomComponentManifest
): object | undefined {
  const key = declarationKey(manifest);
  return declarationsOf.get(PomClass)!.get(key) ?? sharedDeclarations.get(key);
}

/** Whether `manifest`'s class, as the compiled `PomClass` reaches it, is a
 * shared one, as an installed package's is in a Session. */
export function isSharedPom(
  PomClass: object,
  manifest: PomComponentManifest
): boolean {
  // One that has not registered is in no build, so the lookup finds none.
  const declared = declaredClass(PomClass, manifest)!;
  return declarationsOf.get(declared) === sharedDeclarations;
}

/** The names of the compiled classes that `manifest`'s class, as the compiled
 * `PomClass` reaches it, is or extends. */
export function compiledAncestry(
  PomClass: object,
  manifest: PomComponentManifest
): string[] {
  const names = [manifest.className];
  let declared: object | null | undefined = declaredClass(PomClass, manifest);
  while (declared) {
    const compiled = compiledPoms.get(declared);
    if (compiled) names.push(compiled.className);
    declared = Object.getPrototypeOf(declared) as object | null;
  }
  return names;
}

/** Whether `manifest`'s class, as `PomClass` reaches it, declares a root: the
 * class of that file and name in `PomClass`'s build, or else among the
 * shared classes, read on the class as it runs. Undefined when neither has
 * registered it yet. */
export function compiledRootDeclared(
  PomClass: object,
  manifest: PomComponentManifest
): boolean | undefined {
  const key = declarationKey(manifest);
  const read = rootsRead.get(PomClass) ?? new Map<string, boolean>();
  const known = read.get(key);
  if (known !== undefined) return known;
  const own = declarationsOf.get(PomClass)?.get(key);
  if (own) {
    const root = declaresRoot(own);
    rootsRead.set(PomClass, read.set(key, root));
    return root;
  }
  const shared = sharedDeclarations.get(key);
  return shared && declaresRoot(shared);
}

/** Registers `PomClass`, compiled to `manifest`, with the classes of a build
 * of Page Objects. */
export type RegisterCompiledPom = (
  PomClass: object,
  manifest: PomManifest
) => void;

const registerIn =
  (declarations: Declarations): RegisterCompiledPom =>
  (PomClass, manifest) => {
    compiledPoms.set(PomClass, manifest);
    declarations.set(declarationKey(manifest), PomClass);
    declarationsOf.set(PomClass, declarations);
    // A class registered again is compiled again, so it reads afresh.
    rootsRead.delete(PomClass);
  };

/** Registers a class with the shared classes. */
export const registerCompiledPom: RegisterCompiledPom =
  registerIn(sharedDeclarations);

/** A registration for one build of Page Objects, such as one bundle a
 * Session loads: the classes it registers reach each other, and no other
 * build's. */
export const buildRegistration = (): RegisterCompiledPom =>
  registerIn(new Map());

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
