/**
 * The Connections pill's name once WebMCP publication settles in `state`, as
 * the runtime reports it (`ayme.webMCP.publicationStatus`). The names are
 * the panel's own (packages/inspector/src/panel/domain/connections.ts), so a
 * renamed state fails the start of every test, before its own checks.
 */
export function settledPillName(state: string) {
  const label = {
    disabled: "off",
    active: "published",
    unavailable: "unavailable",
    failed: "failed",
    disposed: "stopped",
  }[state];
  if (!label)
    throw new Error(`WebMCP publication has not settled: it is ${state}.`);
  return `Connections: WebMCP ${label}`;
}
