// The Page Object Code the decorators keep, by class and by method. Only
// pageObjectCode.ts runs it, which lint enforces (eslint.config.js), so
// every failure is reported; the decorators only keep it.
import type { AvailabilityPredicate, AymeModelOptions } from "./decorators";

// Each decorated method's predicate, by the method itself: the registry reads
// it along an instance's prototype chain, so inherited actions keep theirs.
const availabilityPredicates = new WeakMap<
  object,
  AvailabilityPredicate<never>
>();

// Each decorated class's options, by the class itself: `modelOption` reads
// them along the class's own prototype chain, so a subclass inherits its
// base's and the nearest class declaring that option wins.
const modelOptions = new WeakMap<object, AymeModelOptions<never>>();

export function keepAvailabilityPredicate(
  method: object,
  predicate: AvailabilityPredicate<never>
): void {
  availabilityPredicates.set(method, predicate);
}

export function keepModelOptions(
  PomClass: object,
  { root, present, available }: AymeModelOptions<never>
): void {
  modelOptions.set(PomClass, {
    ...modelOptions.get(PomClass),
    ...(root && { root }),
    ...(present && { present }),
    ...(available && { available }),
  });
}

/** The availability predicate `@ayme.action` kept for `method`. */
export function availabilityPredicateOf(
  method: unknown
): AvailabilityPredicate<never> | undefined {
  // A WeakMap answers undefined for a key that is not an object.
  return availabilityPredicates.get(method as object);
}

/**
 * The `root`, `present` or `available` predicate `@ayme` kept for `PomClass` or, when it
 * declares none, for the nearest base class that does.
 */
export function modelOption<Key extends "root" | "present" | "available">(
  PomClass: unknown,
  key: Key
): AymeModelOptions<never>[Key] {
  for (
    let Class: unknown = PomClass;
    typeof Class === "function";
    Class = Object.getPrototypeOf(Class)
  ) {
    const predicate = modelOptions.get(Class)?.[key];
    if (predicate) return predicate;
  }
  return undefined;
}

/** Whether `PomClass` declares or inherits a `root` option: a read of the
 * declaration, which runs no code. */
export const declaresRoot = (PomClass: unknown): boolean =>
  modelOption(PomClass, "root") !== undefined;
