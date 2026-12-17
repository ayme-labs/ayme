/**
 * What the person has selected. One selection is shared by the navigator,
 * the detail pane and Runs. Each lens owns the kinds it selects.
 */
export type Selection =
  /** The page as a whole. */
  | { kind: "page" }
  /** A Page Object on the page, by path, e.g. "ListPage.items[1]". */
  | { kind: "object"; path: string }
  /**
   * A Page Object member, by path, e.g. "ListPage.addItemButton", or a
   * collection member such as "ListPage.items". With `model`, a model's
   * member, e.g. "ListItem.nameButton", shown on that model's detail: a
   * top-level Page Object's member can have the same path.
   */
  | { kind: "member"; path: string; model?: string }
  /** A Page Object Model, by class name. */
  | { kind: "model"; className: string }
  /** A live tool, by name. */
  | { kind: "tool"; name: string };

export const pageSelection: Selection = { kind: "page" };
