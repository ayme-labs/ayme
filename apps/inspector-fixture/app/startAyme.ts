import { createAyme, type Ayme } from "@ayme-dev/ayme";
import type { PageObjectConstructor } from "@ayme-dev/ayme/internal";
import { mountInspector } from "@ayme-dev/inspector";

import { ListPage } from "#pom/ListPage";

declare global {
  interface Window {
    /**
     * The page's runtime, which the end-to-end tests read and run tools on
     * as the app does, and the live tool list.
     */
    fixtureAyme?: Ayme;
  }
}

/**
 * Mounts the Inspector, then starts the runtime with a Page Object (the
 * ListPage by default), the way the ayme integrations do. `mount: "after"`
 * mounts the Inspector once the runtime started with its Page Object, and
 * `mount: "session"` leaves it to the session's `inspector` option.
 * `dogfood` mounts it for dogfooding and registers
 * `alsoRegister`, the Inspector's own Page Object compiled by the plugin.
 * The page reports whether it started on <html>, and its runtime on `window`, so the
 * e2e tests can tell a broken fixture or a runtime that never listed its
 * tools from a broken Inspector.
 */
export function startAyme({
  PageObject = ListPage,
  mount = "before",
  dogfood = false,
  alsoRegister = [],
}: {
  PageObject?: PageObjectConstructor;
  mount?: "before" | "after" | "session";
  dogfood?: boolean;
  alsoRegister?: readonly PageObjectConstructor[];
} = {}) {
  const root = document.documentElement.dataset;
  try {
    let inspector =
      mount === "before" ? mountInspector({ dogfood }) : undefined;
    const runtime = createAyme({
      inspector: mount === "session",
    });
    window.fixtureAyme = runtime;
    runtime.pom.register(PageObject);
    for (const Other of alsoRegister) runtime.pom.register(Other);
    const stop = runtime.start();
    if (mount === "after") inspector = mountInspector({ dogfood });
    root.fixture = "ready";
    return () => {
      for (const Other of alsoRegister) runtime.pom.unregister(Other);
      runtime.pom.unregister(PageObject);
      stop();
      inspector?.dispose();
    };
  } catch (error) {
    root.fixture = "failed";
    root.fixtureError = error instanceof Error ? error.message : String(error);
    throw error;
  }
}
