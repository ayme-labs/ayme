import type { Locator, Page } from "@playwright/test";

import { isCollectionElement } from "../../shared";
import {
  interactionOf,
  type CallSubject,
  type Interaction,
} from "../domain/interactions";
import { mayHold } from "../domain/playwrightCalls";
import { memberPathOf, noteCollectionElement } from "../domain/memberReads";
import { noteLocatorOrigin } from "../domain/locatorOrigins";
import type { ActionCalls } from "../application/run";

// The Page's input devices, which a Page Object may save as properties.
const inputDevices = new Set<string | symbol>(["keyboard", "mouse"]);

/**
 * Wraps a session's Page so every call it makes, and every call of a locator,
 * a keyboard or a mouse derived from it, synchronously or as `all()`'s items,
 * goes through the wrapper; a Page a locator returns is the wrapped Page
 * again.
 *
 * `onInteraction` hears each call that is an Interaction, before it runs,
 * with the member that handed out its locator, when one did, and for a
 * member read from a collection, the key `elementKeyOf` gives its element
 * then.
 * `actionCalls`, a Host's, decides when each call starts, or refuses it.
 */
export function instrumentedPage(
  page: Page,
  onInteraction: ((interaction: Interaction) => void) | undefined,
  actionCalls?: ActionCalls,
  elementKeyOf?: (locator: Locator) => Promise<string | undefined>
): Page {
  // Starts `call` once the Host lets an action's call start: a refused call
  // fails as Playwright's own calls do, it rejects.
  const afterAsking = <T>(call: () => T): T | Promise<T> => {
    if (!actionCalls) return call();
    try {
      const waiting = actionCalls.before(false);
      return waiting ? waiting.then(call) : call();
    } catch (error) {
      return Promise.reject(error);
    }
  };
  const isPage = (value: unknown) => value === page;
  // What Playwright hands out besides the Page, its locators and its input
  // devices, through which an action can still reach the browser: a Frame,
  // an ElementHandle, the BrowserContext, another Page, a Dialog. Each is
  // wrapped once, so it stays the same object, and its calls go to the Host.
  const handedOut = new WeakMap<object, object>();
  const gated = (value: unknown): unknown => {
    if (isPage(value)) return proxyPage;
    // A Locator a handler is handed back is a wrapper already, which asks the
    // Host itself.
    if (!actionCalls || targets.has(value as object)) return value;
    if (Array.isArray(value))
      return value.some((each) => isPage(each) || isPlaywrightObject(each))
        ? value.map(gated)
        : value;
    if (!isPlaywrightObject(value)) return value;
    let proxy = handedOut.get(value);
    if (!proxy) {
      proxy = gatedObject(value);
      handedOut.set(value, proxy);
    }
    return proxy;
  };
  const gatedResult = (result: unknown) =>
    result instanceof Promise ? result.then(gated) : gated(result);
  // A listener Playwright calls later runs as the code that registered it,
  // and gets what it is handed wrapped too; removing it by the function the
  // action registered still works.
  const listeners = new WeakMap<Callback, Callback>();
  const listening = (property: string | symbol, args: unknown[]) => {
    const [first, listener, ...rest] = args;
    if (!actionCalls || typeof listener !== "function") return args;
    if (removesListener.has(property)) {
      const bound = listeners.get(listener as Callback);
      return bound ? [first, bound, ...rest] : args;
    }
    if (!addsListener.has(property)) return args;
    let bound = listeners.get(listener as Callback);
    if (!bound) {
      const original = listener as Callback;
      const inAction = actionCalls.bind(original);
      bound = function (this: unknown, ...heard: unknown[]) {
        return inAction.apply(this, heard.map(gated));
      };
      listeners.set(original, bound);
    }
    return [first, bound, ...rest];
  };
  const gatedObject = (target: object): object => {
    // Answering a dialog is what a held call waits for, so it is never held.
    const neverHeld = (target as { _type?: unknown })._type === "Dialog";
    return new Proxy(target, {
      get(_, property) {
        const member: unknown = Reflect.get(target, property);
        // Playwright reads its own fields when it is handed the object back.
        if (typeof property !== "string" || property.startsWith("_"))
          return member;
        if (typeof member !== "function") return gated(member);
        const send = (args: unknown[]) =>
          gatedResult(Reflect.apply(member, target, listening(property, args)));
        // Only a method that always answers with a promise may be held, so
        // a method the runtime does not know answers as it always does.
        if (neverHeld || !isAsync(member))
          return (...args: unknown[]) => {
            try {
              actionCalls!.before(true);
            } catch (error) {
              if (isAsync(member)) return Promise.reject(error);
              throw error;
            }
            return send(args);
          };
        return (...args: unknown[]) => afterAsking(() => send(args));
      },
    });
  };
  // What each wrapper stands in for.
  const targets = new WeakMap<object, unknown>();
  const devices = new Map<string | symbol, object>();
  const device = (property: string | symbol) => {
    let bound = devices.get(property);
    if (!bound) {
      bound = wrapped(
        property as CallSubject,
        Reflect.get(page, property) as object
      );
      devices.set(property, bound);
    }
    return bound;
  };

  function wrapped<T extends object>(subject: CallSubject, target: T): T {
    const call = (target: T, property: string | symbol, args: unknown[]) =>
      (
        Reflect.get(target, property, target) as (...args: unknown[]) => unknown
      ).apply(target, args);
    // Noted with the call that made it, as `all()`'s items are with the
    // `nth` that makes each.
    const bindLocator = (
      locator: object,
      method: string | symbol,
      args: readonly unknown[]
    ) => {
      const bound = wrapped("locator", locator);
      // Playwright makes `item.within(container)` as `container.locator(item)`,
      // so its `nth` counts inside each container, not in all of `item`'s matches.
      if (method === "within")
        noteLocatorOrigin(bound, {
          from: args[0] as object,
          method: "locator",
          args: [proxy],
        });
      else if (typeof method === "string")
        noteLocatorOrigin(bound, {
          from: proxy,
          method,
          args: args.map(asHanded),
        });
      return bound;
    };
    // An element taken from a member's Locator collection is that member's
    // element at its index.
    const element = (locator: object, index: number) => {
      noteCollectionElement(proxy, locator, index);
      return locator;
    };
    const bindResult = (
      result: unknown,
      property: string | symbol,
      args: unknown[]
    ): unknown => {
      if (isPage(result)) return proxyPage;
      if (isLocator(result)) {
        const bound = bindLocator(result as object, property, args);
        const [index] = args;
        if (property === "first") return element(bound, 0);
        if (property === "nth" && typeof index === "number" && index >= 0)
          return element(bound, index);
        return bound;
      }
      if (result instanceof Promise && property === "all")
        return result.then((locators: unknown[]) =>
          locators.map((locator, index) =>
            element(bindLocator(locator as object, "nth", [index]), index)
          )
        );
      return gatedResult(result);
    };
    // Playwright makes `item.within(container)` by calling the container it is
    // handed. A wrapped one would answer a wrapped Locator, which is wrapped
    // again here, and each wrapper would tell of the Locator's calls. Only
    // `within`: `addLocatorHandler` hands its Locator back to the handler,
    // whose calls must still be told.
    const handed = (property: string | symbol, args: unknown[]) =>
      property === "within"
        ? args.map((arg) => targets.get(arg as object) ?? arg)
        : listening(property, args);
    const proxy: T = new Proxy(target, {
      get(_, property) {
        const member: unknown = Reflect.get(target, property);
        if (
          inputDevices.has(property) &&
          typeof member === "object" &&
          member !== null &&
          isPage(target)
        )
          return device(property);
        // Playwright compares its own fields when it is handed a locator
        // back, as `or()` does with the two locators' frames.
        if (typeof property === "string" && property.startsWith("_"))
          return member;
        if (typeof member !== "function") return gated(member);
        // Starts `call` once the Host lets this call start, as it is asked
        // before the call is made.
        const asked = <T>(call: () => T): T | Promise<T> => {
          if (!actionCalls) return call();
          if (mayHold(subject, property)) return afterAsking(call);
          actionCalls.before(true);
          return call();
        };
        const perform = (args: unknown[]) => {
          const run = () =>
            bindResult(
              call(target, property, handed(property, args)),
              property,
              args
            );
          const interaction =
            onInteraction && interactionOf(subject, target, property, args);
          if (!interaction) return run();
          const member = subject === "locator" && memberPathOf(proxy);
          const recorded = member ? { ...interaction, member } : interaction;
          if (!member || !elementKeyOf || !isCollectionElement(member)) {
            onInteraction!(recorded);
            return run();
          }
          // An index names another element once the page reorders, so the
          // element is named as the call starts, before it acts. A dialog may
          // count meanwhile, so the Host is asked again before the call goes
          // on: an action never goes on past a dialog it did not answer.
          const named = (elementKey: string | undefined) =>
            asked(() => {
              onInteraction!(
                elementKey === undefined
                  ? recorded
                  : { ...recorded, elementKey }
              );
              return run();
            });
          return elementKeyOf(target as Locator).then(named, () =>
            named(undefined)
          );
        };
        return (...args: unknown[]) => asked(() => perform(args));
      },
    });
    targets.set(proxy, target);
    return proxy;
  }

  const proxyPage = wrapped("page", page);
  return proxyPage;
}

type Callback = (...args: unknown[]) => unknown;

// The methods that register a function Playwright calls later with what it
// hands out, as their second argument, and those that remove one.
const addsListener = new Set<string | symbol>([
  "on",
  "once",
  "addListener",
  "prependListener",
  "prependOnceListener",
  "route",
  "routeWebSocket",
  "exposeBinding",
  "exposeFunction",
  "addLocatorHandler",
  "waitForEvent",
]);
const removesListener = new Set<string | symbol>([
  "off",
  "removeListener",
  "unroute",
]);

/** `argument` as the call was handed it: Playwright reads an options object at
 * the call, and the caller may change it afterwards. */
function asHanded(argument: unknown): unknown {
  return (argument as object | null | undefined)?.constructor === Object
    ? { ...(argument as object) }
    : argument;
}

const isAsync = (method: unknown) =>
  Object.prototype.toString.call(method) === "[object AsyncFunction]";

/** Whether Playwright's client made `value` to reach the browser through:
 * one of its objects with a channel to the browser, or an instance that
 * holds one, as a FrameLocator holds its Frame. */
function isPlaywrightObject(value: unknown): value is object {
  if (typeof value !== "object" || value === null || value instanceof Promise)
    return false;
  if (isClientObject(value)) return true;
  const prototype: unknown = Object.getPrototypeOf(value);
  return (
    prototype !== Object.prototype &&
    prototype !== null &&
    !Array.isArray(value) &&
    Object.values(value).some(isClientObject)
  );
}

/** Playwright's public API has no brand to test; every object of its client
 * that talks to the browser has a guid on its connection. */
function isClientObject(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { _guid?: unknown })._guid === "string" &&
    "_connection" in value
  );
}

/**
 * Whether a call answered a Locator, which its Page must wrap: Playwright's
 * public API has no brand to test, so its shape tells, as only a Locator
 * both evaluates on all it matches and picks one of them.
 */
function isLocator(value: unknown): value is Locator {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Locator).evaluateAll === "function" &&
    typeof (value as Locator).nth === "function"
  );
}
