// SPIKE (one window), do not merge.
import { useEffect, useState } from "react";

import { howLong } from "../domain";
import { PulseView } from "../view";

/**
 * When something last happened, counted up each second, so a person who
 * watches an agent can tell a quiet one from a stuck one. It keeps its own
 * clock: the list beside it is not drawn again for it.
 */
export function Pulse({
  lastAt,
  running,
}: {
  /** When the newest row happened; null before any did. */
  lastAt: number | null;
  /** The Run that runs now and when it started. */
  running: { name: string; since: number } | null;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  if (running)
    return (
      <PulseView
        busy
        text={`${running.name} has been running for ${howLong(now - running.since)}`}
      />
    );
  if (lastAt === null) return null;
  return (
    <PulseView busy={false} text={`Nothing new for ${howLong(now - lastAt)}`} />
  );
}
