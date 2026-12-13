/** Where the panel sits: floating over the page, or docked to an edge. */
export type Layout = "float" | "left" | "right" | "bottom";

export type ThemePreference = "system" | "light" | "dark";

export type Point = { x: number; y: number };

export type Rect = Point & { width: number; height: number };

/**
 * How the person left the panel. Positions and sizes are in viewport pixels.
 * An unset floating rectangle or logo position means "the default place",
 * which depends on the viewport.
 */
export type Preferences = {
  layout: Layout;
  collapsed: boolean;
  theme: ThemePreference;
  float?: Rect;
  /** The width of the left or right dock. */
  sideWidth: number;
  /** The height of the bottom dock. */
  bottomHeight: number;
  logo?: Point;
  /**
   * The sizes of the panel's regions, set by dragging their dividers. Unset
   * means the layout's default size.
   */
  regions: RegionSizes;
};

/**
 * The preferences as a site stores them: the layout only once the person
 * chose one, so the panel opens in its mount's own layout until then.
 */
export type StoredPreferences = Omit<Preferences, "layout"> & {
  layout?: Layout;
};

/** The navigator's width and Runs' size: its height, or its width as a column. */
export type RegionSizes = {
  navigatorWidth?: number;
  runsHeight?: number;
  runsWidth?: number;
};

export const defaultPreferences: Preferences = {
  layout: "float",
  collapsed: false,
  theme: "system",
  sideWidth: 640,
  bottomHeight: 360,
  regions: {},
};

const layouts: readonly Layout[] = ["float", "left", "right", "bottom"];
const themes: readonly ThemePreference[] = ["system", "light", "dark"];

/**
 * The preferences in a stored value. Each value that is missing or malformed
 * falls back to its default, as does everything when nothing usable is
 * stored, except the layout, which stays unset.
 */
export function decodePreferences(stored: unknown): StoredPreferences {
  if (!isRecord(stored)) return { ...defaultPreferences, layout: undefined };

  return {
    layout: oneOf(stored.layout, layouts),
    collapsed:
      typeof stored.collapsed === "boolean"
        ? stored.collapsed
        : defaultPreferences.collapsed,
    theme: oneOf(stored.theme, themes) ?? defaultPreferences.theme,
    float: isRect(stored.float) ? pick(stored.float, rectKeys) : undefined,
    sideWidth: isSize(stored.sideWidth)
      ? stored.sideWidth
      : defaultPreferences.sideWidth,
    bottomHeight: isSize(stored.bottomHeight)
      ? stored.bottomHeight
      : defaultPreferences.bottomHeight,
    logo: isPoint(stored.logo) ? pick(stored.logo, pointKeys) : undefined,
    regions: readRegions(stored.regions),
  };
}

function readRegions(stored: unknown): RegionSizes {
  if (!isRecord(stored)) return {};
  return Object.fromEntries(
    regionKeys.flatMap((key) =>
      isSize(stored[key]) ? [[key, stored[key]]] : []
    )
  );
}

const regionKeys = ["navigatorWidth", "runsHeight", "runsWidth"] as const;

const pointKeys = ["x", "y"] as const;
const rectKeys = ["x", "y", "width", "height"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function oneOf<T extends string>(value: unknown, options: readonly T[]) {
  return options.find((option) => option === value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isSize(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function isPoint(value: unknown): value is Point {
  return (
    isRecord(value) && pointKeys.every((key) => isFiniteNumber(value[key]))
  );
}

function isRect(value: unknown): value is Rect {
  return (
    isPoint(value) &&
    isSize((value as Rect).width) &&
    isSize((value as Rect).height)
  );
}

function pick<T, K extends keyof T>(value: T, keys: readonly K[]) {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Pick<T, K>;
}
