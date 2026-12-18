import type {
  EntryId,
  RecordedVisit,
  RecorderWarning,
} from "@ayme-dev/recorder/contract";

/** The warnings as the window places them: on the entry each names, and
 * the others, which name none the window lists, in one place. Each keeps
 * the order it was told in. */
export type PlacedWarnings = {
  readonly byEntry: ReadonlyMap<EntryId, readonly string[]>;
  readonly others: readonly string[];
};

export function placeWarnings(
  visits: readonly RecordedVisit[],
  warnings: readonly RecorderWarning[]
): PlacedWarnings {
  const listed = new Set(
    visits.flatMap((visit) => visit.entries.map((entry) => entry.id))
  );
  const byEntry = new Map<EntryId, string[]>();
  const others: string[] = [];
  for (const { entry, message } of warnings)
    if (entry && listed.has(entry))
      byEntry.set(entry, [...(byEntry.get(entry) ?? []), message]);
    else others.push(message);
  return { byEntry, others };
}
