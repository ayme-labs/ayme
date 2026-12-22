"use client";

import * as React from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@ayme-dev/design-system/components/popover";
import { cn } from "@ayme-dev/design-system/lib/utils";

type Size = "sm" | "default";

const SelectContext = React.createContext<{
  value: string;
  size: Size;
  /** How often the list has opened. */
  opened: number;
  open: () => void;
  /** Closes the list where the focus has already moved on. */
  dismiss: () => void;
  /** Closes the list and gives the trigger the focus at once, so the next key acts on the form. */
  close: () => void;
  choose: (value: string) => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  search: React.RefObject<Search>;
} | null>(null);

function useSelect() {
  const select = React.useContext(SelectContext);
  if (!select) throw new Error("A Select's parts go inside a Select.");
  return select;
}

/**
 * shadcn's Select, on the Popover rather than on Radix's Select, which cannot
 * serve a panel inside a page:
 *
 * - It moves the focus until `document.activeElement` changes, which inside a
 *   shadow root stays the host, so an arrow key lands on the last option.
 * - While open it hides the page from assistive technology and from the
 *   pointer, which ayme reports as the page's tools being blocked, and it has
 *   no `modal={false}` to turn that off.
 *
 * The parts keep upstream's names. `SelectValue` shows its children, since
 * the options are not mounted while the list is closed, and `size` is set
 * here for the trigger and the options alike.
 */
function Select({
  value,
  onValueChange,
  size = "default",
  children,
}: {
  /** The chosen item's value. */
  value: string;
  onValueChange: (value: string) => void;
  /** `sm` lines up with a tool panel's text inputs. */
  size?: Size;
  children: React.ReactNode;
}) {
  const [isOpen, setOpen] = React.useState(false);
  const [opened, setOpened] = React.useState(0);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const search = React.useRef(noSearch);
  const open = () => {
    setOpen(true);
    setOpened(opened + 1);
  };
  const dismiss = () => {
    search.current = noSearch;
    setOpen(false);
  };
  const close = () => {
    dismiss();
    triggerRef.current?.focus();
  };

  return (
    <SelectContext.Provider
      value={{
        value,
        size,
        triggerRef,
        search,
        opened,
        open,
        dismiss,
        close,
        choose(next) {
          if (next !== value) onValueChange(next);
          close();
        },
      }}
    >
      <Popover
        open={isOpen}
        onOpenChange={(next) => (next ? open() : dismiss())}
      >
        {children}
      </Popover>
    </SelectContext.Provider>
  );
}

/** What has been typed to find an option, and when its last letter was. */
type Search = { text: string; at: number };

const noSearch: Search = { text: "", at: 0 };

/** Adds a key to the search. Returns whether the key is part of it. */
function addToSearch(
  search: React.RefObject<Search>,
  { key, timeStamp, altKey, ctrlKey, metaKey }: React.KeyboardEvent
) {
  const { text, at } = search.current;
  // A second's pause starts a new search, as in Radix's Select.
  const soFar = timeStamp - at < 1_000 ? text : "";
  if (key.length !== 1 || altKey || ctrlKey || metaKey) return false;
  // On its own, a space opens the list or chooses.
  if (key === " " && !soFar) return false;
  search.current = { text: soFar + key, at: timeStamp };
  return true;
}

/** The option the search means: the next that starts with it, from the focused one on. */
function findOption(
  options: readonly HTMLElement[],
  { text }: Search,
  focused: number
) {
  // The same letter again moves through the options that start with it.
  const repeated = [...text].every((letter) => letter === text[0]);
  const start = repeated ? focused + 1 : Math.max(focused, 0);
  const prefix = (repeated ? text.slice(0, 1) : text).toLowerCase();
  return [...options.slice(start), ...options.slice(0, start)].find((option) =>
    option.textContent.trim().toLowerCase().startsWith(prefix)
  );
}

const optionsOf = (list: HTMLElement) => [
  ...list.querySelectorAll<HTMLElement>('[role="option"]'),
];

function SelectTrigger({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof PopoverTrigger>, "onKeyDown" | "ref">) {
  const { size, open, search, triggerRef } = useSelect();
  return (
    <PopoverTrigger
      data-slot="select-trigger"
      role="combobox"
      aria-haspopup="listbox"
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "flex w-fit cursor-default items-center justify-between gap-2 rounded-md border border-input bg-background text-left whitespace-nowrap focus-visible:border-transparent focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50",
        // The arrow has a margin inside its icon, so it sits closer to the border than the text.
        // Stryker disable all: Tailwind classes are styling, which no test reads.
        size === "sm"
          ? "h-7.5 pr-1.5 pl-2.25 text-xs"
          : "h-9 pr-2 pl-3 text-sm",
        // Stryker restore all
        className
      )}
      {...props}
      ref={triggerRef}
      onKeyDown={(event) => {
        if (
          !addToSearch(search, event) &&
          event.key !== "ArrowDown" &&
          event.key !== "ArrowUp"
        )
          return;
        event.preventDefault();
        open();
      }}
    >
      {children}
      {/* The span's colour gives way to forced colours; one on the icon would not. */}
      <span className="flex-none text-muted-foreground">
        {/* Stryker disable next-line all: Tailwind classes are styling, which no test reads. */}
        <ChevronDownIcon className={size === "sm" ? "size-3.5" : "size-4"} />
      </span>
    </PopoverTrigger>
  );
}

/** What the trigger shows: the chosen item's text, cut off where it is too long. */
function SelectValue({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="select-value"
      className={cn("min-w-0 truncate", className)}
      {...props}
    />
  );
}

function SelectContent({
  className,
  align = "start",
  ...props
}: Omit<
  React.ComponentProps<typeof PopoverContent>,
  | "onBlur"
  | "onKeyDown"
  | "onOpenAutoFocus"
  | "onCloseAutoFocus"
  | "onEscapeKeyDown"
>) {
  const { search, opened, close, dismiss, triggerRef } = useSelect();
  return (
    <PopoverContent
      // A new list each time: one that opens again while it fades out would
      // keep its old focus handling, and leave the focus on the trigger.
      key={opened}
      data-slot="select-content"
      role="listbox"
      align={align}
      // As in Radix's Select, so the list keeps off the window's edges.
      collisionPadding={10}
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "max-h-(--radix-popover-content-available-height) w-auto max-w-(--radix-popover-content-available-width) min-w-(--radix-popover-trigger-width) overflow-x-hidden overflow-y-auto overscroll-contain p-1",
        className
      )}
      {...props}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        const options = optionsOf(event.currentTarget as HTMLElement);
        const chosen = options.findIndex(
          (option) => option.getAttribute("aria-selected") === "true"
        );
        const option =
          (search.current.text &&
            findOption(options, search.current, chosen)) ||
          options[Math.max(chosen, 0)];
        option?.focus({ preventScroll: true });
        // The list gets its height once it is placed, before the next frame.
        requestAnimationFrame(() =>
          option?.scrollIntoView({ block: "nearest" })
        );
      }}
      onEscapeKeyDown={(event) => {
        // The list took it, so it closes nothing of the page around the panel.
        event.stopPropagation();
        close();
      }}
      // Radix gives the trigger the focus once the list has faded out, which
      // would take it back from a field someone has moved on to.
      onCloseAutoFocus={(event) => event.preventDefault()}
      // Radix hears a focus move on `document`, which one inside a shadow root
      // never reaches. A press on the trigger closes the list by itself.
      onBlur={({ currentTarget, relatedTarget }) => {
        if (
          relatedTarget &&
          relatedTarget !== triggerRef.current &&
          !currentTarget.contains(relatedTarget)
        )
          dismiss();
      }}
      onKeyDown={(event) => {
        const options = optionsOf(event.currentTarget);
        const focused = options.indexOf(event.target as HTMLElement);
        if (event.key === "Tab") {
          // The browser moves on from the trigger, as from any field.
          close();
          return;
        }
        const move = moves[event.key];
        if (addToSearch(search, event))
          findOption(options, search.current, focused)?.focus();
        else if (event.key === "Enter" || event.key === " ")
          options[focused]?.click();
        else if (move) move(options, focused)?.focus();
        else return;
        event.preventDefault();
      }}
    />
  );
}

/** The option each key moves to, from the focused one's index. */
const moves: Record<
  string,
  (options: readonly HTMLElement[], focused: number) => HTMLElement | undefined
> = {
  ArrowDown: (options, focused) => options[focused + 1],
  ArrowUp: (options, focused) => options[focused - 1],
  Home: (options) => options[0],
  End: (options) => options.at(-1),
};

function SelectItem({
  className,
  value,
  children,
  ...props
}: Omit<
  React.ComponentProps<"div">,
  "onClick" | "onPointerMove" | "role" | "tabIndex"
> & { value: string }) {
  const { value: chosen, size, choose } = useSelect();
  return (
    <div
      data-slot="select-item"
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "flex w-full cursor-default items-center justify-between gap-2 rounded-sm select-none focus:bg-accent focus:outline-hidden focus:text-accent-foreground",
        // Its text and its check sit under the trigger's text and arrow.
        // Stryker disable all: Tailwind classes are styling, which no test reads.
        size === "sm"
          ? "py-1.25 pr-0.5 pl-1.25 text-xs"
          : "py-1.5 pr-1 pl-2 text-sm",
        // Stryker restore all
        className
      )}
      {...props}
      role="option"
      aria-selected={value === chosen}
      tabIndex={-1}
      onClick={() => choose(value)}
      // The pointer and the arrow keys move one highlight, not one each.
      onPointerMove={(event) =>
        event.currentTarget.focus({ preventScroll: true })
      }
    >
      <span className="min-w-0 wrap-anywhere">{children}</span>
      <span className="size-3.5 flex-none">
        {value === chosen && <CheckIcon className="size-3.5" />}
      </span>
    </div>
  );
}

export { Select, SelectContent, SelectItem, SelectTrigger, SelectValue };
