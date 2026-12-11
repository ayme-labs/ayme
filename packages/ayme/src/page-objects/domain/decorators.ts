import type { Locator } from "@playwright/test";

import { noteMemberRead } from "../../runs/domain";

// The decorators mark a class or member; the build integration reads the
// marks from source and generates the Page Object Tools and Children. The
// decorators also keep what only exists at runtime: `@ayme` a model's root
// and presence predicates, `@ayme.action` an action's availability
// predicate, and the child marks note each value a child hands out, so an
// Interaction on it names its member.

/**
 * A Page Object Model's presence predicate (ADR-0061). It gets the live Page
 * Object as `self` and answers whether the Page Object is on the page now.
 * It runs read-only with the observation and never with a call, so it must
 * not scroll, click, focus or change the page.
 */
export type PresencePredicate<Self = unknown> = (
  self: Self
) => boolean | Promise<boolean>;

/**
 * A Page Object Model's root predicate (ADR-0061). It gets the live Page
 * Object as `self` and answers the locator of the element that anchors it,
 * its Page Object Root. It runs read-only with the observation and never
 * with a call, so it must not scroll, click, focus or change the page.
 */
export type RootPredicate<Self = unknown> = (
  self: Self
) => Locator | Promise<Locator>;

export type AymeModelOptions<Self = unknown> = {
  /**
   * What the Page Object stands for in the product, which agents read in its
   * definition. A subclass inherits it and may declare its own.
   */
  description?: string;
  /**
   * The locator of the element that anchors the Page Object (its Page Object
   * Root): the Page Object is present while the locator resolves to one
   * rendered element, which the page state marks with its name and at
   * which its availability is measured. A subclass inherits it and may
   * declare its own.
   */
  root?: RootPredicate<Self>;
  /**
   * When the Page Object is on the page (Page Object Presence). Without it,
   * a model with a root is present while the root is, and a top-level model
   * without one while it is registered. A subclass inherits it and may
   * declare its own.
   */
  present?: PresencePredicate<Self>;
};

/**
 * What an availability predicate answers: `true` when the action can run now,
 * a string when it cannot and the string is the Availability Reason, `false`
 * when it cannot and there is no reason to give.
 */
export type ActionAvailability = boolean | string;

/**
 * An action's availability predicate (ADR-0062). It gets the live Page
 * Object as `self`, runs read-only with the observation and never with the
 * call, so it must not scroll, click, focus or change the page.
 */
export type AvailabilityPredicate<Self = unknown> = (
  self: Self
) => ActionAvailability | Promise<ActionAvailability>;

export type AymeActionOptions<Self = unknown> = {
  description?: string;
  /**
   * When the action can run (Action Availability). Without it, the action
   * shares its Page Object's availability. One predicate may serve several
   * actions.
   */
  available?: AvailabilityPredicate<Self>;
  /**
   * Marks the action as one that cannot be undone, such as deleting a record
   * or submitting an order. Its tool published over WebMCP says so with
   * `consequentialHint`, and the Inspector marks it. ayme still runs it
   * like any other tool. The build reads it from source, so it must
   * be `true` or `false` as written; `false` is the same as leaving it out.
   */
  destructive?: boolean;
};

// Each decorated method's predicate, by the method itself: the registry reads
// it along an instance's prototype chain, so inherited actions keep theirs.
const availabilityPredicates = new WeakMap<
  object,
  AvailabilityPredicate<never>
>();

/** Package-internal: the availability predicate `@ayme.action` kept for `method`. */
export function availabilityPredicateOf(
  method: unknown
): AvailabilityPredicate<never> | undefined {
  // A WeakMap answers undefined for a key that is not an object.
  return availabilityPredicates.get(method as object);
}

// Each decorated class's options, by the class itself: `modelOption` reads
// them along the class's own prototype chain, so a subclass inherits its
// base's and the nearest class declaring that option wins.
const modelOptions = new WeakMap<object, AymeModelOptions<never>>();

/**
 * Package-internal: the `root` or `present` predicate `@ayme` kept for
 * `PomClass` or, when it declares none, for the nearest base class that does.
 */
export function modelOption<Key extends "root" | "present">(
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

type PageObjectClass = abstract new (...args: never[]) => unknown;
// The standard decorator context requires a method signature that accepts any arguments.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMethod<This> = (this: This, ...args: any[]) => any;

type LegacyClassDecorator = (target: PageObjectClass) => void;
type StandardClassDecorator = <Class extends PageObjectClass>(
  target: Class,
  context: ClassDecoratorContext<Class>
) => void;
type AymeClassDecorator = LegacyClassDecorator & StandardClassDecorator;

type LegacyMethodDecorator = (
  target: object,
  propertyKey: string | symbol,
  descriptor: PropertyDescriptor
) => void;
type StandardMethodDecorator = <This, Value extends AnyMethod<This>>(
  value: Value,
  context: ClassMethodDecoratorContext<This, Value>
) => void;
type AymeActionDecorator = LegacyMethodDecorator & StandardMethodDecorator;

function markAction(
  target: object,
  propertyKey: string | symbol,
  descriptor: PropertyDescriptor
): void;
function markAction<This, Value extends AnyMethod<This>>(
  value: Value,
  context: ClassMethodDecoratorContext<This, Value>
): void;
function markAction(
  value: object,
  contextOrKey: unknown,
  descriptor?: PropertyDescriptor
) {
  void value;
  void contextOrKey;
  void descriptor;
}

/**
 * A member decorator that keeps `predicate` for the method it is applied
 * to: the descriptor's value in legacy mode, the value itself in standard.
 */
function keepingPredicate(
  predicate: AvailabilityPredicate<never>
): AymeActionDecorator {
  return ((
    value: object,
    _context: unknown,
    descriptor?: PropertyDescriptor
  ) => {
    const method: unknown = descriptor?.value ?? value;
    if (typeof method === "function")
      availabilityPredicates.set(method, predicate);
  }) as AymeActionDecorator;
}

/** A class decorator that keeps `options`' predicates for the class it is applied to. */
function keepingPredicates(
  options: AymeModelOptions<never>
): AymeClassDecorator {
  return ((target: PageObjectClass) => {
    const { root, present } = options;
    if (root || present)
      modelOptions.set(target, {
        ...modelOptions.get(target),
        ...(root && { root }),
        ...(present && { present }),
      });
  }) as AymeClassDecorator;
}

function aymeClass(target: PageObjectClass): void;
function aymeClass<Class extends PageObjectClass>(
  target: Class,
  context: ClassDecoratorContext<Class>
): void;
function aymeClass<Self>(options?: AymeModelOptions<Self>): AymeClassDecorator;
function aymeClass(
  targetOrOptions?: PageObjectClass | AymeModelOptions<never>
) {
  if (typeof targetOrOptions === "function") return;
  return keepingPredicates(targetOrOptions ?? {});
}

function action(
  target: object,
  propertyKey: string | symbol,
  descriptor: PropertyDescriptor
): void;
function action<This, Value extends AnyMethod<This>>(
  value: Value,
  context: ClassMethodDecoratorContext<This, Value>
): void;
function action<Self>(options?: AymeActionOptions<Self>): AymeActionDecorator;
function action(...args: unknown[]) {
  // Applied directly, a member decorator receives two or three arguments in
  // both decorator modes; the options form receives at most one.
  if (args.length >= 2) return;
  const options = args[0] as AymeActionOptions<never> | undefined;
  return options?.available ? keepingPredicate(options.available) : markAction;
}

export type AymeChildOptions = {
  /** What the part stands for, which agents read in the model's definition. */
  description?: string;
};

type LegacyMemberDecorator = (
  target: object,
  propertyKey: string | symbol,
  descriptor?: PropertyDescriptor
) => void;
type StandardFieldDecorator = <This, Value>(
  value: undefined,
  context: ClassFieldDecoratorContext<This, Value>
) => void;
type StandardGetterDecorator = <This, Value>(
  value: (this: This) => Value,
  context: ClassGetterDecoratorContext<This, Value>
) => void;
type AymeChildDecorator = LegacyMemberDecorator &
  StandardFieldDecorator &
  StandardGetterDecorator;
type AymeCollectionDecorator = AymeChildDecorator & StandardMethodDecorator;

/**
 * The child mark: the build reads it from source; at runtime it notes what
 * the member hands out on each read, as a collection's elements when
 * `collection`. A field in legacy mode is not reachable from its decorator;
 * the registry's observation notes it instead, as its value stays the same
 * object.
 */
function markChild(collection: boolean): AymeCollectionDecorator {
  // A getter or method that notes what it returns, for the member `name`.
  const noting = (name: string, read: (...args: unknown[]) => unknown) =>
    function (this: object, ...args: unknown[]) {
      return noteMemberRead(this, name, collection, read.apply(this, args));
    };
  return ((
    value: unknown,
    contextOrKey: unknown,
    descriptor?: PropertyDescriptor
  ) => {
    if (typeof contextOrKey !== "object" || contextOrKey === null) {
      const name = String(contextOrKey);
      if (descriptor?.get) descriptor.get = noting(name, descriptor.get);
      else if (typeof descriptor?.value === "function")
        descriptor.value = noting(name, descriptor.value as () => unknown);
      return;
    }
    const context = contextOrKey as { kind: string; name: string | symbol };
    const name = String(context.name);
    if (context.kind === "field")
      return function (this: object, initial: unknown) {
        return noteMemberRead(this, name, collection, initial);
      };
    if (typeof value === "function")
      return noting(name, value as () => unknown);
  }) as AymeCollectionDecorator;
}

function child(
  target: object,
  propertyKey: string | symbol,
  descriptor?: PropertyDescriptor
): void;
function child<This, Value>(
  value: undefined,
  context: ClassFieldDecoratorContext<This, Value>
): void;
function child<This, Value>(
  value: (this: This) => Value,
  context: ClassGetterDecoratorContext<This, Value>
): void;
function child(options?: AymeChildOptions): AymeChildDecorator;
function child(...args: unknown[]): unknown {
  // Applied directly, a member decorator receives two or three arguments in
  // both decorator modes; the options form receives at most one.
  if (args.length >= 2)
    return (markChild(false) as (...args: unknown[]) => unknown)(...args);
  return markChild(false);
}

function collection(
  target: object,
  propertyKey: string | symbol,
  descriptor?: PropertyDescriptor
): void;
function collection<This, Value>(
  value: undefined,
  context: ClassFieldDecoratorContext<This, Value>
): void;
function collection<This, Value>(
  value: (this: This) => Value,
  context: ClassGetterDecoratorContext<This, Value>
): void;
function collection<This, Value extends AnyMethod<This>>(
  value: Value,
  context: ClassMethodDecoratorContext<This, Value>
): void;
function collection(options?: AymeChildOptions): AymeCollectionDecorator;
function collection(...args: unknown[]): unknown {
  if (args.length >= 2)
    return (markChild(true) as (...args: unknown[]) => unknown)(...args);
  return markChild(true);
}

/**
 * Marks a Page Object Model and keeps its root and presence predicates when
 * it has them. `@ayme.action` marks a Page Object Action, which becomes a
 * Page Object Tool, and keeps its availability predicate when it has one.
 * `@ayme.child` declares a Page Object Child that is one element or one
 * Page Object, `@ayme.collection` a Child Collection.
 */
export const ayme = Object.assign(aymeClass, { action, child, collection });
