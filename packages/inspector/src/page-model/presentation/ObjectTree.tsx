import {
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import {
  BoxIcon,
  ChevronRightIcon,
  FileIcon,
  GlobeIcon,
  LayersIcon,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@ayme-dev/design-system/lib/utils";

import type { PageObjectNode } from "../domain/pageModel";
import {
  objectRows,
  revealSelection,
  type ObjectTree as ObjectTreeState,
} from "../domain/objectTree";
import { rowFocusRing, rowPress } from "../../shared/view";
import type { OnHover, Selection } from "../../navigation/domain";
import { hoverHandlers } from "../view/hover";
import { Missing, notPresentBriefly } from "../view/Missing";

const kindIcon: Record<PageObjectNode["kind"], LucideIcon> = {
  page: FileIcon,
  component: BoxIcon,
  collection: LayersIcon,
  item: BoxIcon,
};

/**
 * The Page Objects on the page as a tree, under the page itself. An object
 * not on the page starts closed, so what isn't there takes one row. Only
 * what is not on the page is marked: muted, and saying so when hovered.
 */
export function ObjectTree({
  host,
  objects,
  selection,
  onHover,
  onPickPage,
  onPickObject,
  objectTree,
  onObjectTreeChange,
}: {
  /** The page's host, e.g. localhost:5173. */
  host: string;
  objects: readonly PageObjectNode[];
  selection: Selection;
  /** Called with what the pointer is over, for the page's dashed highlight. */
  onHover: OnHover;
  onPickPage: () => void;
  onPickObject: (node: PageObjectNode) => void;
  /** How the tree is opened up, which the tab keeps. */
  objectTree: ObjectTreeState;
  onObjectTreeChange: (objectTree: ObjectTreeState) => void;
}) {
  // A pinned child shows its Page Object's row as the selected one.
  const selectedPath =
    selection.kind === "object"
      ? selection.path
      : selection.kind === "member" && selection.model === undefined
        ? selection.path.slice(0, selection.path.lastIndexOf("."))
        : undefined;
  // The objects around the selection show open, and stay open once shown.
  const shown = revealSelection(objects, objectTree, selectedPath);
  const rows = [...objectRows(objects, shown.open)];
  const setOpen = (path: string, open: boolean) =>
    onObjectTreeChange({ ...shown, open: { ...shown.open, [path]: open } });
  useEffect(() => {
    if (shown !== objectTree) onObjectTreeChange(shown);
  }, [shown, objectTree, onObjectTreeChange]);

  // An object that closes on its own, as it leaves the page, takes the rows
  // under it away; focus on one of them moves to the closest row left.
  const tree = useRef<HTMLDivElement>(null);
  const focused = focusedPath(tree.current);
  useLayoutEffect(() => {
    if (focused === undefined || rows.some(({ node }) => node.path === focused))
      return;
    const kept = parentPaths(focused).find((path) =>
      rows.some(({ node }) => node.path === path)
    );
    if (kept) rowElement(tree.current, kept)?.focus();
  });

  return (
    <div ref={tree} role="tree" aria-label="Page objects">
      <TreeRow
        label="Page /"
        name="/"
        depth={0}
        icon={GlobeIcon}
        type={host}
        selected={selection.kind === "page"}
        onClick={onPickPage}
      />
      {rows.map(({ node, depth, open }) => (
        <TreeRow
          key={node.key}
          label={node.path}
          name={node.name}
          depth={depth}
          icon={kindIcon[node.kind]}
          type={
            node.kind === "collection"
              ? `${node.className}[${node.itemCount ?? 0}]`
              : node.kind === "page"
                ? "page"
                : node.className
          }
          live={node.live}
          threw={node.threw}
          open={open}
          onOpenChange={(next) => setOpen(node.path, next)}
          selected={node.path === selectedPath}
          onClick={() => onPickObject(node)}
          {...hoverHandlers(
            onHover,
            node.live ? { path: node.path } : undefined
          )}
        />
      ))}
    </div>
  );
}

/**
 * The paths above `path`, closest first: "A.items[1].b" gives
 * "A.items[1]", "A.items" and "A". Read from the path, so it works for an
 * object that is gone from the page model.
 */
function parentPaths(path: string): string[] {
  const parent = path.replace(/(\.[^.[\]]+|\[\d+\])$/, "");
  return parent === path ? [] : [parent, ...parentPaths(parent)];
}

/** The path of the tree's row that has focus, before this render changes it. */
function focusedPath(tree: HTMLElement | null) {
  const root = tree?.getRootNode() as Document | ShadowRoot | undefined;
  const active = root?.activeElement;
  if (!tree || !active || !tree.contains(active)) return undefined;
  return active.getAttribute("aria-label") ?? undefined;
}

function rowElement(tree: HTMLElement | null, path: string) {
  return tree?.querySelector<HTMLElement>(
    `[role="treeitem"][aria-label="${CSS.escape(path)}"]`
  );
}

function rowClass(selected: boolean) {
  return cn(
    // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
    "flex h-7.5 w-full items-center gap-1.75 rounded-md pr-2 pl-(--indent) text-left hover:bg-muted",
    rowFocusRing,
    rowPress,
    selected && "bg-accent hover:bg-accent"
  );
}

function TreeRow({
  label,
  name = label,
  depth,
  icon: Icon,
  type,
  live,
  threw,
  open,
  onOpenChange,
  selected,
  onClick,
  onMouseEnter,
  onMouseLeave,
}: {
  /** Its accessible name: the object's path. */
  label: string;
  name?: string;
  depth: number;
  icon: LucideIcon;
  type: string;
  /** Undefined for the page itself. */
  live?: boolean;
  /** Why it is not on the page, when Page Object Code threw. */
  threw?: string;
  /** Whether its children show; undefined when it has none. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  selected: boolean;
  onClick: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}) {
  const onKeyDown = (event: KeyboardEvent) => {
    const next = { ArrowRight: true, ArrowLeft: false }[event.key];
    if (open === undefined || next === undefined || next === open) return;
    event.preventDefault();
    onOpenChange?.(next);
  };
  return (
    <Missing live={live} threw={threw}>
      <button
        type="button"
        role="treeitem"
        aria-level={depth + 1}
        aria-expanded={open}
        aria-selected={selected}
        aria-label={label}
        aria-description={live === false ? notPresentBriefly(threw) : undefined}
        className={rowClass(selected)}
        // Stryker disable next-line ObjectLiteral,ArithmeticOperator,StringLiteral: the indent is styling, which no test reads.
        style={{ "--indent": `${8 + depth * 16}px` } as CSSProperties}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        {open === undefined ? (
          <span className="size-3 flex-none" />
        ) : (
          <span
            aria-hidden
            data-toggle
            className="-mr-0.5 flex size-3 flex-none items-center justify-center text-muted-foreground hover:text-foreground"
            onClick={(event) => {
              event.stopPropagation();
              onOpenChange?.(!open);
            }}
          >
            <ChevronRightIcon
              // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
              className={cn("size-3", open && "rotate-90")}
            />
          </span>
        )}
        <Icon
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "size-3.5 flex-none text-muted-foreground",
            live === false && "text-muted-foreground/60"
          )}
          aria-hidden
        />
        <span
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "min-w-0 truncate font-mono text-xs",
            live === false && "text-muted-foreground"
          )}
          title={name}
        >
          {name}
        </span>
        {/* The type gives way first. */}
        <span
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "min-w-0 shrink-[1000] truncate text-xs text-muted-foreground",
            live === false && "text-muted-foreground/60"
          )}
        >
          {type}
        </span>
      </button>
    </Missing>
  );
}
