import { Fragment, type ReactNode } from "react";
import {
  BoxIcon,
  ChevronRightIcon,
  CrosshairIcon,
  ListTreeIcon,
  MapPinIcon,
  WrenchIcon,
  XIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@ayme-dev/design-system/components/badge";
import { cn } from "@ayme-dev/design-system/lib/utils";

import type {
  ObjectAction,
  PageObjectModel,
  PageObjectNode,
} from "../domain/pageModel";
import type { OnHover, RenderRun } from "../../navigation/domain";
import { hoverHandlers } from "./hover";
import { clampedError, Missing, notPresentBriefly } from "./Missing";
import {
  chip,
  DestructiveMark,
  ModelLink,
  rowFocusRing,
  rowPress,
} from "../../shared/view";

/**
 * The page as a whole: its host, the page Page Objects on it, and the
 * page-wide tools such as snapshot.
 */
export function PageDetail({
  host,
  pages,
  modelCount,
  tools,
  renderRun,
  onHover,
  onOpenObject,
}: {
  host: string;
  pages: readonly PageObjectNode[];
  modelCount: number;
  /** The page-wide tools, run through the run slot. */
  tools: readonly string[];
  renderRun: RenderRun;
  /** Called with what the pointer is over, for the page's dashed highlight. */
  onHover: OnHover;
  onOpenObject: (node: PageObjectNode) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-4.5">
      <DetailHead
        title="Page /"
        kind={`${host} · ${plural(modelCount, "page object model", "page object models")}`}
      />
      <DetailSection
        title="On this page"
        count={pages.length}
        icon={MapPinIcon}
      >
        {pages.map((page) => (
          <LinkRow
            key={page.key}
            name={page.path}
            kind="page"
            live={page.live}
            threw={page.threw}
            onClick={() => onOpenObject(page)}
            {...hoverHandlers(
              onHover,
              page.live ? { path: page.path } : undefined
            )}
          />
        ))}
      </DetailSection>
      {tools.length > 0 && (
        <DetailSection title="Tools" count={tools.length} icon={WrenchIcon}>
          <div className="grid grid-cols-1 gap-2">
            {tools.map((toolName) => (
              <Fragment key={toolName}>{renderRun({ toolName })}</Fragment>
            ))}
          </div>
        </DetailSection>
      )}
    </div>
  );
}

/**
 * A Page Object on the page: its model, its actions through the run slot,
 * and its children as found on the page now.
 */
export function ObjectDetail({
  node,
  owner,
  pinned,
  onHover,
  renderRun,
  onOpenModel,
  onOpenObject,
  onPin,
}: {
  node: PageObjectNode;
  /** The path of the Page Object or collection it is part of, if any. */
  owner?: string;
  /** The path of its simple child kept outlined on the page, if any. */
  pinned?: string;
  /** Called with what the pointer is over, for the page's dashed highlight. */
  onHover: OnHover;
  renderRun: RenderRun;
  onOpenModel: (className: string) => void;
  /** Goes to a Page Object or collection, by path. */
  onOpenObject: (path: string) => void;
  /** Keeps a simple child outlined, by path. */
  onPin: (path: string) => void;
}) {
  const count = node.itemCount ?? 0;
  return (
    <div className="grid grid-cols-1 gap-4.5">
      <DetailHead
        title={node.path}
        model={node.className}
        collection={node.kind === "collection"}
        onOpenModel={onOpenModel}
        kind={
          // A collection whose getter threw has no count to show.
          node.kind === "collection" && node.threw === undefined
            ? plural(count, "item", "items")
            : undefined
        }
        missing={!node.live}
        threw={node.threw}
      />
      {owner !== undefined && (
        <p className="-mt-2 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          Part of
          <button
            type="button"
            aria-label={`Open its owner ${owner}`}
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            className={cn(chip, "font-mono")}
            onClick={() => onOpenObject(owner)}
            {...hoverHandlers(onHover, { path: owner })}
          >
            <BoxIcon className="size-3" aria-hidden />
            <span className="min-w-0 truncate" title={owner}>
              {owner}
            </span>
            <ChevronRightIcon className="size-3" aria-hidden />
          </button>
        </p>
      )}
      {node.kind === "collection" && node.actions.length > 0 && (
        <p className="-mt-2 text-xs leading-normal text-muted-foreground">
          Collection actions run on one item.
        </p>
      )}
      <Actions
        actions={node.actions}
        item={node.kind === "item" ? node.path : undefined}
        renderRun={renderRun}
      />
      {node.members.length > 0 && (
        <DetailSection
          title="Children"
          count={node.members.length}
          icon={ListTreeIcon}
        >
          {node.members.map((member) =>
            node.kind === "collection" ? (
              <LinkRow
                key={member.name}
                name={member.name}
                kind={member.className}
                state={member.state}
                live={member.live}
                threw={member.threw}
                icon={BoxIcon}
                onClick={() => onOpenObject(member.path)}
                {...hoverHandlers(
                  onHover,
                  member.live ? { path: member.path } : undefined
                )}
              />
            ) : (
              <MemberRow
                key={member.name}
                name={member.name}
                kind={memberKind(member)}
                locator={member.kind === "locator"}
                state={member.state}
                live={member.live}
                threw={member.threw}
                note={member.description}
                path={member.path}
                onHover={onHover}
                {...(member.kind === "locator"
                  ? {
                      pinned: pinned === member.path,
                      onClick: () =>
                        pinned === member.path
                          ? onOpenObject(node.path)
                          : onPin(member.path),
                    }
                  : {
                      onClick: () =>
                        onOpenObject(member.objectPath ?? member.path),
                    })}
              />
            )
          )}
        </DetailSection>
      )}
    </div>
  );
}

/**
 * A Page Object Model: its instances on this page, its actions (dimmed when
 * none of their tools is live, i.e. no Page Object of it is on the page) and
 * its members.
 */
export function ModelDetail({
  model,
  actions,
  instances,
  onHover,
  renderRun,
  pinned,
  onOpenModel,
  onOpenObject,
  onPin,
}: {
  model: PageObjectModel;
  /** Its actions, one per live tool, or one not runnable when none is live. */
  actions: readonly ObjectAction[];
  /** Its Page Objects on the page now. */
  instances: readonly PageObjectNode[];
  /** Called with what the pointer is over, for the page's dashed highlight. */
  onHover: OnHover;
  renderRun: RenderRun;
  /** The path of its simple child kept outlined on the page, if any. */
  pinned?: string;
  onOpenModel: (className: string) => void;
  onOpenObject: (node: PageObjectNode) => void;
  /** Keeps a simple child outlined, by path. */
  onPin: (path: string) => void;
}) {
  const onPage = instances.length > 0;
  return (
    <div className="grid grid-cols-1 gap-4.5">
      <DetailHead title={model.className} missing={!onPage} />
      {(model.description || !onPage) && (
        <p className="-mt-2 text-xs leading-normal text-muted-foreground wrap-anywhere">
          {[
            model.description,
            !onPage &&
              `Its actions become tools when a ${model.className} is on the page.`,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
      {onPage && (
        <DetailSection
          title="On this page"
          count={instances.length}
          icon={MapPinIcon}
        >
          {instances.map((instance) => (
            <LinkRow
              key={instance.key}
              name={instance.path}
              live
              onClick={() => onOpenObject(instance)}
              {...hoverHandlers(onHover, { path: instance.path })}
            />
          ))}
        </DetailSection>
      )}
      <Actions actions={actions} renderRun={renderRun} />
      {model.members.length > 0 && (
        <DetailSection
          title="Children"
          count={model.members.length}
          icon={ListTreeIcon}
        >
          {model.members.map((member) => (
            // One row whether the model is on the page or not, so it keeps
            // its focus as the model's first Page Object comes.
            <MemberRow
              key={member.name}
              name={member.name}
              kind={memberKind(member)}
              locator={member.kind === "locator"}
              // There when it is there on one of the model's Page Objects.
              live={instances.some((instance) =>
                instance.members.some(
                  (candidate) =>
                    candidate.name === member.name && candidate.live
                )
              )}
              note={member.description}
              path={member.path}
              onHover={onHover}
              {...(member.kind === "locator"
                ? {
                    pinned: pinned === member.path,
                    onClick: () =>
                      pinned === member.path
                        ? onOpenModel(model.className)
                        : onPin(member.path),
                  }
                : // A child Page Object's page in this lens is its model's.
                  { onClick: () => onOpenModel(member.className!) })}
            />
          ))}
        </DetailSection>
      )}
    </div>
  );
}

/**
 * A detail's head: its title, which links its class name to the model, such
 * as `ListPage.items[0]: ListItem`, then its kind. Only something not on the
 * page is marked, once, as not present, and says why when a read of it failed.
 */
function DetailHead({
  title,
  kind,
  model,
  collection = false,
  onOpenModel,
  missing = false,
  threw,
}: {
  title: string;
  kind?: string;
  /** The Page Object Model to link to. */
  model?: string;
  /** Whether it is a collection of the model's Page Objects. */
  collection?: boolean;
  onOpenModel?: (className: string) => void;
  missing?: boolean;
  /** Why it is not on the page, when a read of it failed. */
  threw?: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-1">
        <h3 className="font-mono text-sm font-semibold wrap-anywhere">
          {title}
          {model && (
            <>
              <span className="font-normal text-muted-foreground">: </span>
              <ModelLink model={model} onOpen={() => onOpenModel?.(model)} />
              {collection && (
                <span className="font-normal text-muted-foreground">[]</span>
              )}
            </>
          )}
        </h3>
        {kind && (
          <span
            className="min-w-0 truncate text-xs text-muted-foreground"
            title={kind}
          >
            {kind}
          </span>
        )}
        {threw && (
          <span
            data-head-threw
            className="flex items-start gap-1.5 text-xs leading-normal text-destructive"
          >
            <FailedRead error={threw} />
          </span>
        )}
      </div>
      {missing && (
        <Badge
          variant="outline"
          // eslint-disable-next-line shadcn/no-restyle -- the only muted outline Badge, a status rather than a label; a variant waits for a second one.
          className="text-muted-foreground"
        >
          Not present
        </Badge>
      )}
    </div>
  );
}

/** Why a read failed, with the icon of a failed Run, whose colour the caller
 * gives it: most often it is an error in the project's own code. */
function FailedRead({ error }: { error: string }) {
  return (
    <>
      <XIcon className="size-3.5 flex-none" aria-hidden />
      <span className={clampedError}>{error}</span>
    </>
  );
}

function DetailSection({
  title,
  count,
  icon: Icon,
  children,
}: {
  title: string;
  count: number;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="grid grid-cols-1 gap-1">
      <h4 className="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
        <Icon className="size-3.5" aria-hidden />
        {title} · {count}
      </h4>
      {children}
    </section>
  );
}

function Actions({
  actions,
  item,
  renderRun,
}: {
  actions: readonly ObjectAction[];
  /** For a collection item's actions: the item they run on, by path. */
  item?: string;
  renderRun: RenderRun;
}) {
  if (!actions.length) return null;
  return (
    <DetailSection title="Actions" count={actions.length} icon={ZapIcon}>
      <div className="grid grid-cols-1 gap-2">
        {actions.map((action) =>
          action.live ? (
            <Fragment key={action.toolName}>
              {renderRun({ toolName: action.toolName, item })}
            </Fragment>
          ) : (
            <OffPageAction key={action.name} action={action} />
          )
        )}
      </div>
    </DetailSection>
  );
}

/**
 * An action whose tool isn't live, since its Page Object isn't on the page:
 * shown, but not runnable. The model's head says it is not present.
 */
function OffPageAction({ action }: { action: ObjectAction }) {
  return (
    <div
      role="group"
      aria-label={action.name}
      aria-disabled
      className="grid grid-cols-1 gap-1 rounded-lg border border-dashed px-3 py-2.5 opacity-60"
    >
      {/* The badge wraps below the name when the pane is narrow. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="flex min-w-0 grow items-center gap-1.5">
          <span
            className="min-w-0 truncate font-mono text-xs font-semibold"
            title={action.name}
          >
            {action.name}
          </span>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {action.signature}
          </span>
        </span>
        {action.destructive && (
          <span className="ml-auto flex flex-none items-center">
            <DestructiveMark />
          </span>
        )}
      </div>
      {action.description && (
        <p className="text-xs leading-normal text-muted-foreground wrap-anywhere">
          {action.description}
        </p>
      )}
    </div>
  );
}

const rowClass = cn(
  // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
  "flex h-7.5 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted",
  rowFocusRing,
  rowPress
);

/** A row that goes somewhere: a child Page Object, an instance or a model. */
function LinkRow({
  name,
  kind,
  state,
  live,
  threw,
  icon: Icon,
  onClick,
  onMouseEnter,
  onMouseLeave,
}: {
  name: string;
  kind?: string;
  state?: string;
  /** Undefined where presence doesn't apply. */
  live?: boolean;
  /** Why it is not on the page, when a read of it failed. */
  threw?: string;
  icon?: LucideIcon;
  onClick: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}) {
  const description = describe(kind, state, live, threw);
  return (
    <Missing live={live} threw={threw} description={description}>
      <button
        type="button"
        aria-label={name}
        aria-description={description}
        className={rowClass}
        onClick={onClick}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
      >
        <MemberName
          name={name}
          kind={kind}
          state={state}
          live={live}
          icon={Icon}
        />
        <ChevronRightIcon
          className="size-3.5 flex-none text-muted-foreground"
          aria-hidden
        />
      </button>
    </Missing>
  );
}

/**
 * A child of a Page Object or model: hovering it highlights it on the page
 * (dashed) while it is there. A simple child is pinned with `pinned`, which
 * clicking toggles: it stays highlighted (solid) and looks like the tree's
 * selected row. A child Page Object leads to its page, which its chevron
 * says. Its declaration's description shows under its name.
 */
function MemberRow({
  name,
  kind,
  locator,
  state,
  live,
  threw,
  note,
  path,
  pinned,
  onHover,
  onClick,
}: {
  name: string;
  kind?: string;
  /** A locator, or a child Page Object. */
  locator: boolean;
  state?: string;
  live?: boolean;
  /** Why it is not on the page, when its read failed, shown under its name. */
  threw?: string;
  /** The description its child declaration gives. */
  note?: string;
  /** Its path, which the page highlights. */
  path: string;
  /** A simple child's: whether it is pinned. Undefined for one that leads to a page. */
  pinned?: boolean;
  onHover: OnHover;
  onClick: () => void;
}) {
  // Its icon shows a plain locator is one; assistive technology hears it.
  const description = describe(
    kind ?? (locator ? "locator" : undefined),
    state,
    live,
    threw
  );
  return (
    <Missing live={live} description={description}>
      <button
        type="button"
        aria-label={name}
        aria-description={
          [description, note].filter(Boolean).join(". ") || undefined
        }
        aria-pressed={pinned}
        className={cn(
          rowClass,
          // Stryker disable next-line ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
          (note || threw) &&
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "h-auto min-h-7.5 flex-col items-stretch gap-0.5 py-1.5",
          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
          pinned && "bg-accent hover:bg-accent"
        )}
        onClick={onClick}
        {...hoverHandlers(onHover, live === false ? undefined : { path })}
      >
        {/* One line, whether a note goes under it or not. */}
        <span className="flex w-full min-w-0 items-center gap-2">
          <MemberName
            name={name}
            kind={kind}
            state={state}
            live={live}
            icon={locator ? CrosshairIcon : BoxIcon}
          />
          {pinned === undefined && (
            <ChevronRightIcon
              className="size-3.5 flex-none text-muted-foreground"
              aria-hidden
            />
          )}
        </span>
        {threw && (
          // Under the name, its icon under the row's.
          <span
            data-threw
            className="flex items-start gap-2 text-2xs leading-snug text-destructive"
          >
            <FailedRead error={threw} />
          </span>
        )}
        {note && (
          // Under the name, past the icon.
          <span
            data-note
            className="pl-5.5 text-2xs leading-snug text-muted-foreground wrap-anywhere"
          >
            {note}
          </span>
        )}
      </button>
    </Missing>
  );
}

/**
 * A child's kind: its child Page Object's model, or for a locator nothing,
 * since its icon says so, but `locator[]` for a collection of them. Search
 * shows the same, so a child reads alike in both.
 */
export function memberKind(member: {
  kind: "locator" | "component";
  className?: string;
  collection?: boolean;
}) {
  if (member.kind === "locator")
    return member.collection ? "locator[]" : undefined;
  return `${member.className}${member.collection ? "[]" : ""}`;
}

function MemberName({
  name,
  kind,
  state,
  live,
  icon: Icon,
}: {
  name: string;
  kind?: string;
  state?: string;
  live?: boolean;
  icon?: LucideIcon;
}) {
  // What isn't on the page is muted throughout: its name to the colour
  // of a present row's kind, the rest further.
  const missing = live === false;
  const muted = missing && "text-muted-foreground/60";
  return (
    <>
      {Icon && (
        <Icon
          className={cn("size-3.5 flex-none text-muted-foreground", muted)}
          aria-label={Icon === CrosshairIcon ? "Locator" : "Page object"}
        />
      )}
      <span
        className={cn(
          "truncate font-mono text-xs",
          missing && "text-muted-foreground"
        )}
        title={name}
      >
        {name}
      </span>
      {kind && (
        // Past the row's width the kind gives way before the name.
        <span
          className={cn(
            "min-w-0 shrink-[1000] truncate text-xs text-muted-foreground",
            muted
          )}
          title={kind}
        >
          {kind}
        </span>
      )}
      <span className="flex-1" />
      {state && (
        <span
          className={cn(
            "text-xs whitespace-nowrap text-muted-foreground",
            muted
          )}
        >
          {state}
        </span>
      )}
    </>
  );
}

function describe(
  kind: string | undefined,
  state: string | undefined,
  live: boolean | undefined,
  threw?: string
) {
  return (
    [kind, state, live === false && notPresentBriefly(threw)]
      .filter(Boolean)
      .join(" · ") || undefined
  );
}

function plural(count: number, singular: string, pluralForm: string) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}
