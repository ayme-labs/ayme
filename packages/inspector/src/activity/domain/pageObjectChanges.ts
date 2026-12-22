// SPIKE (one window), do not merge: a step's Page Object changes, read from
// the notation of a Page Object Tool's `changes`, for a card to draw.

/** One line of the changes: how deep it is, what it says, and whether it
 * names something that came, went or changed. */
export type ChangeLine = {
  /** Its indent, in spaces. */
  readonly indent: number;
  readonly text: string;
  readonly mark: "added" | "removed" | "changed" | null;
};

/**
 * The lines of `changes`, as `page_objects` writes a page: a Page Object
 * after `+` appeared, and so did the lines under it; one that ends in
 * `(removed)` went away; a value with an arrow changed, and so did a
 * collection marked `(reordered)`. The marks' own words are left out of the
 * text.
 */
export function changeLines(changes: string): ChangeLine[] {
  // The indent of the Page Object that appeared, while its lines follow.
  let appeared: number | undefined;
  return changes
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const indent = line.length - line.trimStart().length;
      const said = line.trim();
      if (appeared !== undefined && indent <= appeared) appeared = undefined;
      if (said.startsWith("+ ")) {
        appeared = indent;
        return { indent, text: said.slice(2), mark: "added" as const };
      }
      const text = said.replace(/^- /, "");
      if (appeared !== undefined) return { indent, text, mark: "added" };
      if (/\s*\(removed\)$/.test(text))
        return {
          indent,
          text: text.replace(/\s*\(removed\)$/, ""),
          mark: "removed",
        };
      return {
        indent,
        text,
        mark: /\s→\s|\(reordered\)$/.test(text) ? "changed" : null,
      };
    });
}

/** The Page Objects the changes name, by their class: `ProjectRow` of
 * `- ProjectRow po5 (removed)`, and `ProjectsPage` of `ProjectsPage po1`. */
export function namedClasses(changes: string): ReadonlySet<string> {
  const names = new Set<string>();
  for (const { text } of changeLines(changes)) {
    const found = /^([A-Z][\w$]*)(\s+\w+)?$/.exec(text);
    if (found) names.add(found[1]!);
  }
  return names;
}
