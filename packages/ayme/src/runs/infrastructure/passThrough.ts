import type { Locator, Page } from "@playwright/test";

import { inPage, type InPage } from "../../in-page";
import { whileActing } from "./actionsInFlight";
import {
  elementsOf,
  kindOf,
  type CallSubject,
} from "../domain/playwrightCalls";

/**
 * What a call on the runtime's Page acts on, as ayme's Playwright call table
 * says: undefined for one that only reads, waits, builds a locator,
 * configures or scrolls, which runs as it is; else the elements a pointer
 * action hit-tests, which an excluded subtree lets pointer events reach.
 */
export function describeCall(
  subject: CallSubject,
  target: object,
  method: string | symbol,
  args: unknown[]
): Locator[] | undefined {
  const kind = kindOf(subject, method);
  if (kind === undefined || kind === "none") return undefined;
  return kind === "point"
    ? (elementsOf(subject, target, method as string, args) as Locator[])
    : [];
}

const wrappedPages = new WeakMap<object, Page>();

/**
 * The runtime's Pages (the browser runtime's instrumentation): every call
 * that acts counts as running while it does (`actionsSettled`), and each
 * pointer action reaches the elements under an excluded subtree, which it
 * lets through while it covers one. Reads, waits and configuration run as
 * they are (`kindOf` says which calls act).
 */
export function passThroughPage(page: Page): Page {
  // Wrapped once: each install of the instrumentation answers the same proxy.
  const existing = wrappedPages.get(page);
  if (existing) return existing;
  const wrappers = new WeakMap<object, object>();

  function wrapResult(result: unknown): unknown {
    if (result === page) return wrap(page, "page");
    if (isLocator(result)) return wrap(result, "locator");
    if (Array.isArray(result)) return result.map(wrapResult);
    if (result instanceof Promise) return result.then(wrapResult);
    return result;
  }

  function wrap<T extends object>(target: T, subject: CallSubject): T {
    const cached = wrappers.get(target);
    if (cached) return cached as T;

    const proxy = new Proxy(target, {
      get(target, property) {
        const member: unknown = Reflect.get(target, property, target);
        if (
          subject === "page" &&
          (property === "keyboard" || property === "mouse") &&
          typeof member === "object" &&
          member !== null
        )
          return wrap(member, property);
        if (typeof member !== "function") return member;

        return (...args: unknown[]) => {
          const hitTargets = describeCall(subject, target, property, args);
          if (!hitTargets) return wrapResult(member.apply(target, args));
          // No pointer to let through: the call runs as it is, counted as acting.
          if (hitTargets.length === 0)
            return wrapResult(
              whileActing(document, () => member.apply(target, args))
            );
          return (async () =>
            wrapResult(
              await whileActing(document, () =>
                passThroughWhileCovered(hitTargets, () =>
                  member.apply(target, args)
                )
              )
            ))();
        };
      },
    });
    wrappers.set(target, proxy);
    return proxy;
  }

  const proxy = wrap(page, "page");
  wrappedPages.set(page, proxy);
  wrappedPages.set(proxy, proxy);
  return proxy;
}

function isLocator(value: unknown): value is Locator {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Locator).evaluateAll === "function" &&
    typeof (value as Locator).nth === "function"
  );
}

// Lets a pointer action reach the elements under an excluded subtree, such as
// the Inspector's panel: while one of its targets comes under one, the
// subtree's root lets pointer events through until the action ends, with the
// runtime's hit-test mark. The in-page module does the looking and the
// marking. Playwright Lite retries a failed hit-target check after 0, 20, 100,
// 100, then 500ms; polling at 25ms keeps detection ahead of the early retries.
const COVER_POLL_MS = 25;

/** The pointer actions now letting events through, per page's module. */
const holds = new WeakMap<InPage, number>();

export async function passThroughWhileCovered<T>(
  targets: readonly Locator[],
  action: () => T
): Promise<Awaited<T>> {
  if (targets.length === 0) return await action();
  const module = inPage(targets[0]!.page());
  // The only thing a pointer action asks of the page when nothing is excluded.
  if (!(await module.hasExcludedSubtree().catch(() => false)))
    return await action();

  let done = false;
  let held = false;
  void (async () => {
    while (!done) {
      for (const target of targets) {
        const covered = await module
          .coveredByExcluded(target)
          .catch(() => false);
        if (done) return;
        if (covered) {
          held = true;
          hold(module);
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, COVER_POLL_MS));
    }
  })();
  try {
    return await action();
  } finally {
    done = true;
    if (held) await release(module);
  }
}

function hold(module: InPage) {
  const count = (holds.get(module) ?? 0) + 1;
  holds.set(module, count);
  if (count === 1) void module.passThroughExcluded(true).catch(() => {});
}

async function release(module: InPage) {
  const count = (holds.get(module) ?? 1) - 1;
  holds.set(module, count);
  if (count === 0) await module.passThroughExcluded(false).catch(() => {});
}
