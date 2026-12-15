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
// other's classes.
const sharedDeclarations: Declarations = new Map();
// The build each class registered with.
const declarationsOf = new WeakMap<object, Declarations>();
// Whether the classes each class reaches declare a root, as first read, so a
// later registration, such as one of a rebuild a Session refuses, cannot
// change it.
const rootsRead = new WeakMap<object, Map<string, boolean>>();
const declarationKey = (manifest: PomComponentManifest) =>
  JSON.stringify([manifest.file, manifest.className]);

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
  const reached =
    declarationsOf.get(PomClass)?.get(key) ?? sharedDeclarations.get(key);
  if (!reached) return undefined;
  const root = declaresRoot(reached);
  rootsRead.set(PomClass, read.set(key, root));
  return root;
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
