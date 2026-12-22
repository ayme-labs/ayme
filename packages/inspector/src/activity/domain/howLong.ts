// SPIKE (one window), do not merge.

/** A span of time in whole seconds, minutes or hours, as "8 s" or "3 min":
 * a count a person reads at a glance needs no fractions. */
export function howLong(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
}
