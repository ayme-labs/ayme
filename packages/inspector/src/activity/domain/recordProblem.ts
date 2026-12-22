// SPIKE (one window), do not merge.

/**
 * Why Record did nothing, for a person who pressed it in this window. The
 * Recorder's own words are for one who attaches it from a terminal: they
 * speak of an address and of attaching again.
 */
export function recordProblem(error: string): string {
  const pages = /has (\d+) pages open/.exec(error)?.[1];
  if (/exactly one page open/.test(error))
    return `Recording needs the app's browser to have one tab open${
      pages === undefined ? "" : `, and it has ${pages}`
    }. Close the other tabs, then press Record again. Nothing was recorded.`;
  return error;
}
