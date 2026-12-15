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
/** Whether the classes one class reaches declare a root, by file and class
 * name, as first read. */
type RootsRead = WeakMap<object, Map<string, boolean>>;
// As each class's own build declares them, so a later class of the same file
// and name, such as an older copy the entry imports, cannot change them:
// read as the class registers for itself and the classes of other files,
// which its module imports and so registers before it, and for the classes
// of its own file, which the compiler registers in the order the file
// declares them, as first read after.
const ownRootsRead: RootsRead = new WeakMap();
// As the shared classes declare them, for a class whose own build has not
// registered that file and name: its own build's answer wins once it has,
// such as when it imports the class lazily after a candidate's installed
// copy of it answered.
const sharedRootsRead: RootsRead = new WeakMap();
const declarationKey = (manifest: PomComponentManifest) =>
  JSON.stringify([manifest.file, manifest.className]);

function readRoot(
  read: RootsRead,
  PomClass: object,
  key: string,
  declarations: Declarations
): boolean | undefined {
  const roots = read.get(PomClass) ?? new Map<string, boolean>();
  const known = roots.get(key);
  if (known !== undefined) return known;
  const reached = declarations.get(key);
  if (!reached) return undefined;
  const root = declaresRoot(reached);
  read.set(PomClass, roots.set(key, root));
  return root;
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
  return (
    readRoot(
      ownRootsRead,
      PomClass,
      key,
      declarationsOf.get(PomClass) ?? sharedDeclarations
    ) ?? readRoot(sharedRootsRead, PomClass, key, sharedDeclarations)
  );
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
    sharedRootsRead.delete(PomClass);
    ownRootsRead.delete(PomClass);
    for (const node of [manifest, ...manifest.components])
      if (node === manifest || node.file !== manifest.file)
        readRoot(ownRootsRead, PomClass, declarationKey(node), declarations);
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
