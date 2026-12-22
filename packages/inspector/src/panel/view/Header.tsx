import type { PointerEvent, ReactNode, Ref } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  GripVerticalIcon,
  Maximize2Icon,
  Minimize2Icon,
  MinusIcon,
  MonitorIcon,
  MoonIcon,
  PanelBottomIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PictureInPicture2Icon,
  SunIcon,
  type LucideIcon,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { usePortalContainer } from "@ayme-dev/design-system/lib/portal-container";
import { cn } from "@ayme-dev/design-system/lib/utils";

import { AymeMark, focusRing, pressableIcon, Tip } from "../../shared/view";
import type { Layout, ThemePreference } from "../domain/preferences";

const iconButton = cn(
  // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
  "inline-grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
  focusRing,
  pressableIcon
);

/**
 * The panel's header: the ayme title, the theme switch, the layout menu,
 * collapse, and fullscreen where an Agent App offers it. The panel drags by
 * it.
 */
export function Header({
  layout,
  theme,
  onThemeChange,
  onLayoutChange,
  onCollapse,
  onPointerDown,
  collapseRef,
  fullscreen,
  extra,
}: {
  layout: Layout;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  /** Without it, no layout menu: the Inspector fills a window of its own. */
  onLayoutChange?: (layout: Layout) => void;
  /** Without it, no collapse: the Inspector fills a window of its own. */
  onCollapse?: () => void;
  /** A press on the header outside its controls: the start of a drag. */
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  collapseRef?: Ref<HTMLButtonElement>;
  /** Without it, no fullscreen control: nothing offers fullscreen. */
  fullscreen?: { active: boolean; onToggle: () => void };
  /** SPIKE (one window): what a Session's window adds before the theme. */
  extra?: ReactNode;
}) {
  return (
    <header
      className={cn(
        "relative z-10 flex h-header flex-none touch-none items-center gap-1.5 border-b pr-2 pl-3.5 select-none",
        !onPointerDown
          ? "cursor-default"
          : layout === "float"
            ? "cursor-grab active:cursor-grabbing"
            : "cursor-move"
      )}
      onPointerDown={(event) => {
        const target = event.target as Element;
        if (target.closest("button, input, select, textarea, label, a")) return;
        onPointerDown?.(event);
      }}
    >
      {layout === "float" && (
        <GripVerticalIcon
          className="-mr-0.5 -ml-1.5 size-3.5 text-muted-foreground"
          aria-hidden
        />
      )}
      <AymeMark className="h-4.5 w-5.5 flex-none dark:fill-foreground" />
      <h2 className="text-sm font-semibold">ayme</h2>
      <span className="flex-1" />
      {extra}
      <ThemeSwitch theme={theme} onChange={onThemeChange} />
      {onLayoutChange && (
        <LayoutMenu layout={layout} onChange={onLayoutChange} />
      )}
      {onCollapse && (
        <Tip label="Collapse inspector">
          <button
            ref={collapseRef}
            type="button"
            aria-label="Collapse inspector"
            aria-expanded
            className={iconButton}
            onClick={onCollapse}
          >
            <MinusIcon className="size-3.5" />
          </button>
        </Tip>
      )}
      {fullscreen && (
        <Tip label={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}>
          <button
            type="button"
            aria-label={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
            className={iconButton}
            onClick={fullscreen.onToggle}
          >
            {fullscreen.active ? (
              <Minimize2Icon className="size-3.5" />
            ) : (
              <Maximize2Icon className="size-3.5" />
            )}
          </button>
        </Tip>
      )}
    </header>
  );
}

const themes: Record<
  ThemePreference,
  { label: string; next: ThemePreference; Icon: LucideIcon }
> = {
  system: { label: "System", next: "light", Icon: MonitorIcon },
  light: { label: "Light", next: "dark", Icon: SunIcon },
  dark: { label: "Dark", next: "system", Icon: MoonIcon },
};

/** The System / Light / Dark switch: each press moves to the next one. */
function ThemeSwitch({
  theme,
  onChange,
}: {
  theme: ThemePreference;
  onChange: (theme: ThemePreference) => void;
}) {
  const { label, next, Icon } = themes[theme];
  const name = `Theme: ${label}. Switch to ${themes[next].label}.`;
  return (
    <Tip label={name}>
      <button
        type="button"
        aria-label={name}
        className={iconButton}
        onClick={() => onChange(next)}
      >
        <Icon className="size-3.5" />
      </button>
    </Tip>
  );
}

export const layoutNames: Record<Layout, string> = {
  float: "Floating",
  left: "Dock left",
  right: "Dock right",
  bottom: "Dock to bottom",
};

const layoutIcons: Record<Layout, LucideIcon> = {
  float: PictureInPicture2Icon,
  left: PanelLeftIcon,
  right: PanelRightIcon,
  bottom: PanelBottomIcon,
};

const layouts = Object.keys(layoutNames) as Layout[];

/** The small layout menu: floating, or docked left, right or to the bottom. */
function LayoutMenu({
  layout,
  onChange,
}: {
  layout: Layout;
  onChange: (layout: Layout) => void;
}) {
  const container = usePortalContainer();
  const Icon = layoutIcons[layout];
  const name = `Layout: ${layoutNames[layout]}`;
  return (
    <DropdownMenu.Root modal={false}>
      <Tip label={name}>
        <DropdownMenu.Trigger
          aria-label={name}
          className={cn(
            iconButton,
            "flex w-auto gap-0.5 pr-1 pl-1.5 aria-expanded:bg-muted aria-expanded:text-foreground"
          )}
        >
          <Icon className="size-3.5" />
          <ChevronDownIcon className="size-3" />
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content
          aria-label="Layout"
          align="end"
          sideOffset={4}
          className="z-50 flex min-w-47.5 origin-(--radix-dropdown-menu-content-transform-origin) flex-col rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg transition-[opacity,scale] duration-(--duration-fast) ease-(--ease-out) starting:opacity-0 motion-safe:starting:scale-[0.97]"
        >
          <DropdownMenu.RadioGroup
            value={layout}
            onValueChange={(value) => onChange(value as Layout)}
          >
            {layouts.map((option) => {
              const OptionIcon = layoutIcons[option];
              return (
                <DropdownMenu.RadioItem
                  key={option}
                  value={option}
                  className="flex h-7.5 cursor-pointer items-center gap-2 rounded-sm px-2 text-xs focus-visible:outline-hidden data-highlighted:bg-muted"
                >
                  <OptionIcon className="size-3.5 text-muted-foreground in-data-[state=checked]:text-primary" />
                  <span className="flex-1">{layoutNames[option]}</span>
                  <DropdownMenu.ItemIndicator>
                    <CheckIcon className="size-3.5" />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
