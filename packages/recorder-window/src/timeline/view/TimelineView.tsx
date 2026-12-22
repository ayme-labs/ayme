import type {
  CommandResult,
  RecorderCommand,
  RecorderCommandType,
  RecordedVisit,
} from "@ayme-dev/recorder/contract";
import { buttonVariants } from "@ayme-dev/design-system/components/button";
import { Tip } from "@ayme-dev/design-system/components/tip";
import { cn } from "@ayme-dev/design-system/lib/utils";
import {
  ChevronRight,
  Eye,
  Globe,
  Info,
  Keyboard,
  MousePointer2,
  RefreshCw,
  SquareMousePointer,
  TriangleAlert,
  Type,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import {
  entryCardOf,
  entryShows,
  reviewOf,
  type CardEntry,
  type ChangeItem,
  type ChangeLine,
  type Chip,
  type EntryCard as Card,
  type EntryIcon,
  type Note,
  type Review,
} from "../domain/entryCard";

/** Asks the recorder something; the answer, when it is given, is the
 * recorder's. */
type OnCommand = (command: RecorderCommand) => Promise<CommandResult | null>;

const ICONS: Record<EntryIcon, LucideIcon> = {
  click: MousePointer2,
  press: Keyboard,
  fill: Type,
  assertVisible: Eye,
  interaction: SquareMousePointer,
  change: RefreshCw,
};

/** How a row of the timeline comes in when it arrives while the person
 * watches: as the Inspector's runs do, but from below, where new rows come.
 * It has the class from then on, and plays it only as it is put in. */
const enters = (arriving: boolean) =>
  arriving &&
  "transition-[opacity,translate] duration-normal ease-out starting:opacity-0 motion-safe:starting:translate-y-1";

/** The recording as the window lists it: what it says of the setup first,
 * then one section per Visit, each with its entries as they are recorded. */
export function TimelineView({
  visits,
  commands,
  setup,
  arriving,
  onCommand,
}: {
  visits: readonly RecordedVisit[];
  /** Whether what is added now arrives while the person watches. */
  arriving: boolean;
  /** What the window says of the setup, above the first page: it holds for
   * the whole recording. */
  setup?: string | undefined;
  /** What the engine says applies now: an entry can be discarded or
   * restored, and its chips highlight their elements, when it lists those. */
  commands: readonly RecorderCommandType[];
  onCommand: OnCommand;
}) {
  return (
    <main className="flex w-full flex-1 flex-col gap-4 px-3.5 py-3">
      {setup && <Banner note={setup} />}
      {visits.length === 0 ? (
        <p
          data-testid="timeline-empty"
          className="py-12 text-center text-xs text-balance text-muted-foreground"
        >
          No interactions recorded yet.
          {commands.includes("record") && " Press Record, then use the page."}
        </p>
      ) : (
        visits.map((visit, index) => (
          <VisitSection
            key={visit.visitId}
            visit={visit}
            number={index + 1}
            commands={commands}
            arriving={arriving}
            onCommand={onCommand}
          />
        ))
      )}
    </main>
  );
}

/** What a page that broke Playwright's reports says under its heading. */
export const INPUTS_NOT_RECORDED =
  "What you do on this page may not be recorded. Tell your agent what you did here.";

/** A problem that holds for all it stands above: the recording, or a page. */
export function Banner({ note }: { note: string }) {
  return (
    <div
      role="note"
      className="flex gap-2 rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-xs"
    >
      <TriangleAlert
        aria-hidden
        className="mt-px size-3.5 shrink-0 text-warning"
      />
      <p>{note}</p>
    </div>
  );
}

function VisitSection({
  visit,
  number,
  commands,
  arriving,
  onCommand,
}: {
  visit: RecordedVisit;
  number: number;
  commands: readonly RecorderCommandType[];
  arriving: boolean;
  onCommand: OnCommand;
}) {
  const heading = useId();
  // A change no Interaction made that has no row to show is not listed.
  const entries = visit.entries.filter(entryShows);
  const last = entries.length - 1;
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2.5">
      <h2
        id={heading}
        className={cn(
          "flex items-center gap-2.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase after:h-px after:flex-1 after:bg-border",
          enters(arriving)
        )}
      >
        Page {number}
      </h2>
      {visit.inputsNotRecorded && <Banner note={INPUTS_NOT_RECORDED} />}
      <EntryFrame Icon={Globe} line={last >= 0} arriving={arriving}>
        <p
          data-testid="visit-start"
          className="py-1 text-xs wrap-anywhere text-muted-foreground"
        >
          {visit.cause === "openPage" ? "Opened" : "Navigated to"} {visit.url}
        </p>
        {visit.pageObjects !== undefined && (
          <PageObjectsText
            testId="visit-page-objects"
            summary="Page Objects on this page"
            text={visit.pageObjects}
          />
        )}
      </EntryFrame>
      {entries.map((entry, index) =>
        entry.kind === "gap" ? (
          <GapRow
            key={entry.id}
            id={entry.id}
            line={index < last}
            arriving={arriving}
            review={reviewOf(entry, commands)}
            onCommand={onCommand}
          />
        ) : (
          <EntryCard
            key={entry.id}
            entry={entry}
            line={index < last}
            arriving={arriving}
            card={entryCardOf(entry, commands)}
            onCommand={onCommand}
          />
        )
      )}
    </section>
  );
}

/** One entry. While the engine offers it, a quiet Discard shows on its right
 * when it is hovered or has focus, and a discarded entry, struck through,
 * offers to come back. How it shows is read from it (`entryCardOf`): the
 * view only lays it out. */
export function EntryCard({
  entry,
  line,
  arriving,
  card,
  onCommand,
  before,
  foldChanges = false,
}: {
  entry: CardEntry;
  line: boolean;
  arriving: boolean;
  card: Card;
  onCommand: OnCommand;
  /** SPIKE (one window): what the card says above its change rows, such as
   * how the project's Page Objects changed. */
  before?: ReactNode;
  /** SPIKE (one window): the change rows fold behind one row, for a card
   * whose `before` already says what the step did. */
  foldChanges?: boolean;
}) {
  const heading = useId();
  return (
    <EntryFrame Icon={ICONS[card.icon]} line={line} arriving={arriving}>
      <article
        aria-labelledby={heading}
        data-entry={entry.id}
        data-kind={entry.kind}
        data-discarded={card.discarded}
        className="group flex flex-col"
      >
        <div className="flex items-start gap-2">
          <div className="flex min-h-6 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <h3
              id={heading}
              // A change no Interaction made is titled quietly, as the
              // released window does.
              className="text-sm font-semibold wrap-anywhere group-data-[discarded=true]:text-muted-foreground group-data-[discarded=true]:line-through group-data-[kind=change]:text-xs group-data-[kind=change]:font-normal group-data-[kind=change]:text-muted-foreground"
            >
              {card.title}
            </h3>
            <ChipView
              chip={card.target}
              leave={card.leave}
              onCommand={onCommand}
              testId="entry-target"
            />
          </div>
          <ReviewButton review={card} onCommand={onCommand} />
        </div>
        {card.dialog && (
          <p
            data-testid="entry-dialog"
            className="text-xs wrap-anywhere text-muted-foreground"
          >
            {card.dialog}
          </p>
        )}
        {card.note && <EntryNote note={card.note} />}
        <PageObjectTarget target={card.pageObjectTarget} />
        {before}
        {foldChanges && card.changes.length > 0 ? (
          <details className="group/fold mt-2 border-t pt-2">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-sm text-xs font-semibold tracking-wider text-muted-foreground uppercase [&::-webkit-details-marker]:hidden">
              <ChevronRight
                aria-hidden
                className="size-3 group-open/fold:rotate-90"
              />
              Page structure · {card.changes.length}
            </summary>
            <Changes card={card} onCommand={onCommand} plain />
          </details>
        ) : (
          <Changes card={card} onCommand={onCommand} />
        )}
        {/* The one window says the Page Object changes itself, in `before`. */}
        {before === undefined && <PageObjects changed={card.pageObjects} />}
      </article>
    </EntryFrame>
  );
}

/** A Recording Gap: a row of its own between the entries, marked, with
 * one sentence whatever was missed, since the person can act on nothing
 * more (the package names what was missed for the agent). It offers
 * Discard and Restore as a step does, so the person can dismiss it as seen
 * or done again. */
export function GapRow({
  id,
  line,
  arriving,
  review,
  onCommand,
}: {
  id: string;
  line: boolean;
  arriving: boolean;
  review: Review;
  onCommand: OnCommand;
}) {
  return (
    <div
      data-testid="recording-gap"
      data-entry={id}
      data-kind="gap"
      data-discarded={review.discarded}
      className={cn("group flex gap-2.5", enters(arriving))}
    >
      <div aria-hidden className="flex w-6.5 shrink-0 flex-col items-center">
        <div className="mt-1 grid size-6.5 shrink-0 place-items-center rounded-full border border-warning/60 bg-card text-warning">
          <TriangleAlert className="size-3.5" />
        </div>
        <Line shown={line} />
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-dashed border-warning/60 bg-warning/10 py-1.25 pr-1.5 pl-2.5">
        <p className="min-w-0 flex-1 py-1 text-xs group-data-[discarded=true]:text-muted-foreground group-data-[discarded=true]:line-through">
          Something you did here may not be recorded. If it matters, do it
          again.
        </p>
        <ReviewButton review={review} onCommand={onCommand} />
      </div>
    </div>
  );
}

/** An element in a chip, as the Inspector shows a target. Hovering it
 * highlights its element on the page, every element its lookup finds, when
 * it can, and a chip that can shows so by a crosshair. Once a hover found
 * nothing on the page as it is then, its border is dashed, until one finds
 * something again. The target's selector shows on hover. */
function ChipView({
  chip,
  leave,
  onCommand,
  testId,
}: {
  chip: Chip | null;
  leave: RecorderCommand | null;
  onCommand: OnCommand;
  testId: string;
}) {
  const [found, setFound] = useState(true);
  if (!chip) return null;
  const { highlight } = chip;
  const hover = () => {
    if (!highlight) return;
    void onCommand(highlight).then((result) => {
      // "ignored": a later highlight replaced it, and tells instead.
      if (result === "applied") setFound(true);
      else if (result === "notFound") setFound(false);
    });
  };
  return (
    <span
      data-testid={testId}
      title={chip.hint}
      onMouseEnter={hover}
      onMouseLeave={() => leave && onCommand(leave)}
      data-highlights={highlight !== null && found}
      data-gone={highlight !== null && !found}
      className="rounded-sm border bg-background px-1.5 py-px text-xs font-medium wrap-anywhere group-data-[discarded=true]:opacity-60 data-[gone=true]:border-dashed data-[gone=true]:text-muted-foreground data-[highlights=true]:cursor-crosshair data-[highlights=true]:hover:border-ring"
    >
      {chip.text}
    </span>
  );
}

/** Discard, or Restore once the entry is discarded: one button in one place,
 * so that a keyboard's focus stays on it as it changes. Discard is seen while
 * the entry is hovered or the keyboard is on it, and always where nothing
 * hovers. */
function ReviewButton({
  review: { discard, restore },
  onCommand,
}: {
  review: Review;
  onCommand: OnCommand;
}) {
  const command = discard ?? restore;
  if (!command) return null;
  const label = discard ? "Discard" : "Restore";
  const Icon = discard ? X : Undo2;
  return (
    <Tip label={label}>
      <button
        type="button"
        aria-label={label}
        className={cn(
          buttonVariants({ variant: "quiet", size: "icon-xs" }),
          discard &&
            "opacity-0 transition-[opacity,scale,background-color,color] group-hover:opacity-100 group-has-focus-visible:opacity-100 pointer-coarse:opacity-100"
        )}
        onClick={() => onCommand(command)}
      >
        <Icon />
      </button>
    </Tip>
  );
}

/** What the window says of the entry where its change rows would be: a
 * note that asks the person to act is marked with an alert sign, any other
 * is a quiet aside. */
function EntryNote({ note: { text, asks } }: { note: Note }) {
  return (
    <p
      role="note"
      aria-label="Note"
      className="mt-1.5 flex gap-2 border-t py-1.5 text-xs text-muted-foreground"
    >
      {asks ? (
        <TriangleAlert
          aria-hidden
          data-testid="note-asks"
          className="mt-px size-3.5 shrink-0 text-warning"
        />
      ) : (
        <Info aria-hidden className="mt-px size-3.5 shrink-0" />
      )}
      {text}
    </p>
  );
}

/** SPIKE (recorder Page Objects): the Page Object member that holds the
 * entry's target, or that none does: the plainest line, for the window's
 * owners to place. */
function PageObjectTarget({ target }: { target: Card["pageObjectTarget"] }) {
  if (target === undefined) return null;
  return (
    <p
      data-testid="entry-page-object-target"
      className="mt-2 border-t pt-2 text-xs text-muted-foreground"
    >
      Target: {target}
    </p>
  );
}

/** SPIKE (recorder Page Objects): how the project's Page Objects changed
 * with the entry, under its change rows. It says the same change a second
 * time, in the project's own words, so it stays one line until it is
 * opened. */
function PageObjects({ changed }: { changed: Card["pageObjects"] }) {
  if (changed === undefined) return null;
  if (changed === null)
    return (
      <p
        data-testid="entry-page-objects"
        className="mt-2 border-t pt-2 text-xs text-muted-foreground"
      >
        Page Objects: not read for this step.
      </p>
    );
  return (
    <div className="mt-2 border-t pt-2">
      <PageObjectsText
        testId="entry-page-objects"
        summary={`Page Objects: ${changed.summary}`}
        text={changed.text}
      />
    </div>
  );
}

/** Text in the notation of a Page Object Tool's answer, folded under one
 * line. */
function PageObjectsText({
  testId,
  summary,
  text,
}: {
  testId: string;
  summary: string;
  text: string;
}) {
  return (
    <details data-testid={testId} className="text-xs">
      <summary className="cursor-pointer text-muted-foreground">
        {summary}
      </summary>
      <pre className="mt-1 overflow-x-auto rounded bg-muted p-2 font-mono text-2xs leading-snug">
        {text}
      </pre>
    </details>
  );
}

/** The roots of what the entry changed: each element, and what happened to
 * it, with elements of one role in one parent folded into one row. */
function Changes({
  card,
  onCommand,
  plain = false,
}: {
  card: Card;
  onCommand: OnCommand;
  /** Inside a fold, which draws the line above it. */
  plain?: boolean;
}) {
  if (card.changes.length === 0) return null;
  return (
    <ul
      aria-label="What changed"
      className={
        plain
          ? "mt-1.5 flex flex-col gap-1.5"
          : "mt-1.5 flex flex-col gap-1.5 border-t py-1.5"
      }
    >
      {card.changes.map((change, index) =>
        // A folded row holds whether it is expanded: it keeps it by what it
        // folds, as rows before it come and go.
        "folded" in change ? (
          <FoldedRow
            key={change.key}
            change={change}
            leave={card.leave}
            onCommand={onCommand}
          />
        ) : (
          <ChangeRow
            key={index}
            change={change}
            leave={card.leave}
            onCommand={onCommand}
          />
        )
      )}
    </ul>
  );
}

function ChangeRow({
  change,
  leave,
  onCommand,
}: {
  change: ChangeLine;
  leave: RecorderCommand | null;
  onCommand: OnCommand;
}) {
  return (
    <li className="flex flex-wrap items-center gap-2">
      <ChipView
        chip={change.chip}
        leave={leave}
        onCommand={onCommand}
        testId="change-element"
      />
      <Effect text={change.effect} />
    </li>
  );
}

/** A row that folds elements of one role: collapsed at first, its chip
 * expands it to the rows it folds, each of which highlights its own
 * element. Collapsing it clears the highlight, as leaving a chip does: the
 * chip that was hovered goes without a mouse-leave. */
function FoldedRow({
  change,
  leave,
  onCommand,
}: {
  change: Extract<ChangeItem, { folded: unknown }>;
  leave: RecorderCommand | null;
  onCommand: OnCommand;
}) {
  const [expanded, setExpanded] = useState(false);
  const list = useId();
  return (
    <li className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        data-testid="change-element"
        aria-expanded={expanded}
        aria-controls={list}
        onClick={() => {
          if (expanded && leave) void onCommand(leave);
          setExpanded(!expanded);
        }}
        className="flex items-center gap-1 rounded-sm border bg-background py-px pr-1.5 pl-1 text-xs font-medium transition-[scale,border-color] duration-fast ease-out hover:border-ring focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden motion-safe:active:scale-[0.97]"
      >
        <ChevronRight
          aria-hidden
          className="size-3.5 in-aria-expanded:rotate-90"
        />
        {change.chip.text}
      </button>
      <Effect text={change.effect} />
      {expanded && (
        <ul
          id={list}
          aria-label={change.chip.text}
          className="ml-1.5 flex w-full flex-col gap-1.5 border-l pl-3"
        >
          {change.folded.map((row, index) => (
            <ChangeRow
              key={index}
              change={row}
              leave={leave}
              onCommand={onCommand}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function Effect({ text }: { text: string }) {
  return (
    <span
      data-testid="change-effect"
      className="min-w-0 text-xs wrap-anywhere text-muted-foreground"
    >
      {text}
    </span>
  );
}

/** An entry's place on the timeline: its icon on the left, with a line down
 * to the next entry of its Visit, and its card. */
export function EntryFrame({
  Icon,
  line,
  arriving,
  children,
}: {
  Icon: LucideIcon;
  line: boolean;
  arriving: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex gap-2.5", enters(arriving))}>
      <div aria-hidden className="flex w-6.5 shrink-0 flex-col items-center">
        <div className="mt-1 grid size-6.5 shrink-0 place-items-center rounded-full border bg-card text-muted-foreground">
          <Icon className="size-3.5" />
        </div>
        <Line shown={line} />
      </div>
      <div className="min-w-0 flex-1 rounded-lg border bg-card py-1.25 pr-1.5 pl-2.5">
        {children}
      </div>
    </div>
  );
}

/** The line from an icon down to the next one: it reaches across the gap
 * between the two cards. */
function Line({ shown }: { shown: boolean }) {
  if (!shown) return null;
  return (
    <div
      data-testid="timeline-line"
      className="mt-0.75 -mb-2.75 w-px flex-1 bg-border"
    />
  );
}
