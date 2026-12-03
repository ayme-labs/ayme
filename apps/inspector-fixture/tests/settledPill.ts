/**
 * The Connections pill's name once WebMCP publication settles in `state`, as
 * the runtime reports it (`ayme.webMCP.publicationStatus`). The names are
 * the panel's own (packages/inspector/src/panel/domain/connections.ts), so a
 * renamed state fails the start of every test, before its own checks.
 */
export function settledPillName(state: string) {
  const labels: Record<string, string> = {
    disabled: "off",
    active: "published",
    unavailable: "unavailable",
    failed: "failed",
    disposed: "stopped",
  };
  // Own keys only: a state such as "constructor" names no label.
  const label = Object.hasOwn(labels, state) ? labels[state] : undefined;
  if (!label)
    throw new Error(`WebMCP publication has not settled: it is ${state}.`);
  return `Connections: WebMCP ${label}`;
}
