/**
 * SPIKE: tells the server what really changed on the page, so a measurement
 * reads it from there and never from the tool or the agent it measures.
 */
export function log(what: string, detail?: string) {
  navigator.sendBeacon(
    "/__scene-log",
    JSON.stringify({ at: Date.now(), page: location.search, what, detail })
  );
}
