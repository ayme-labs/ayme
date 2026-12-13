import type { BrowserLease, BrowserProvider } from "@e2e-dev/web";

import { APP_PROJECT, AymeSession, endSession } from "../session";

// The e2e runner's browser is a Session's: a provider whose lease is a
// Session of the `ayme` command in the fixture, one per worker. The runner
// attaches to the browser `ayme open` started, so the fixture page a test
// opens is the Session's Tab, and the Inspector window opens as one more tab
// of the same browser, which the Session leaves out of its Tabs.

/** What a worker learns of its Session: the lease's fields travel to the
 * worker, and `join` finds the rest. */
type Handoff = { temporary: string; browserAddress: string };

// Handed over on globalThis: e2e may load the config and a test file as
// separate module instances. `cdpHeaders`, meant for an endpoint's
// credentials, is the one hook of the pinned @e2e-dev/web that runs in the
// worker with the worker's own lease, before its browser attaches; it
// documents no other way for a worker to read its lease. If a version stops
// calling it there, every test fails in its fixture with currentSession()'s
// "No Session" error.
const CURRENT = Symbol.for("ayme-inspector-fixture.session");
type Holder = { [CURRENT]?: Handoff };

/** The Session the worker's browser belongs to. Its tests reach it once
 * their browser is attached, which hands it over: from a test or a fixture
 * that takes the browser, never from `beforeAll`, which runs first. */
export function currentSession(): Promise<AymeSession> {
  const handoff = (globalThis as Holder)[CURRENT];
  if (handoff === undefined)
    throw new Error(
      "No Session: the worker's browser is not attached yet, or the config's browser is not aymeSessions()."
    );
  return AymeSession.join(
    APP_PROJECT,
    handoff.temporary,
    handoff.browserAddress
  );
}

/**
 * A browser provider whose browser is a Session's, one per worker. Each
 * Session ends with the runner process that started it, also when the run
 * is interrupted or killed (`AymeSession.open`).
 */
export function aymeSessions(): BrowserProvider {
  return {
    name: "ayme",
    scope: "worker",
    async acquire(request) {
      const started = performance.now();
      // The run's cancellation, such as an interrupt, ends the Session
      // while it starts.
      const session = await AymeSession.open(
        APP_PROJECT,
        undefined,
        request.signal
      );
      request.log(
        `Session started in ${Math.round(performance.now() - started)} ms at ${session.browserAddress}`
      );
      return { id: session.temporary, cdpEndpoint: session.browserAddress };
    },
    cdpHeaders(lease) {
      (globalThis as Holder)[CURRENT] = {
        temporary: lease.id,
        browserAddress: lease.cdpEndpoint,
      };
      return {};
    },
    // The lease's id is the Session's temporary folder.
    release: (lease: BrowserLease) => endSession(APP_PROJECT, lease.id),
  };
}
