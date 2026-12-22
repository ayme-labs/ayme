import { useState } from "react";

/**
 * Whether what the timeline adds now arrives while the person watches: it
 * does from the second state on. What the first one brings was there before
 * the window, as when it is reloaded during a recording.
 */
export function useArriving(state: object | null): boolean {
  const [first, setFirst] = useState<object | null>(null);
  if (state && !first) setFirst(state);
  return first !== null && state !== first;
}
