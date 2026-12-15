import type { Lens, LensId, SearchEntry } from "./lens";

const MAX_RESULTS = 24;

export type SearchResult = { lens: LensId; entry: SearchEntry };

/** What the page highlights while an entry is hovered. */
export function entryHighlight(entry: SearchEntry) {
  return (
    entry.highlight ??
    (entry.highlightPath ? { path: entry.highlightPath } : undefined)
  );
}

/** The entries of every lens whose label or description holds the query. */
export function searchLenses(
  lenses: readonly Lens[],
  query: string
): SearchResult[] {
  const needle = query.trim().toLowerCase();
  return lenses
    .flatMap((lens) =>
      lens.searchEntries.map((entry) => ({
        lens: entry.lens ?? lens.id,
        entry,
      }))
    )
    .filter(({ entry }) =>
      `${entry.label} ${entry.description ?? ""}`.toLowerCase().includes(needle)
    )
    .slice(0, MAX_RESULTS);
}
