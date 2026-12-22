import type { PointerEvent, Ref } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  GripVerticalIcon,
  Maximize2Icon,
  Minimize2Icon,
  MinusIcon,
  PanelBottomIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PictureInPicture2Icon,
  type LucideIcon,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { AymeMark } from "@ayme-dev/design-system/components/ayme-mark";
import {
  Button,
  buttonVariants,
} from "@ayme-dev/design-system/components/button";
import { ThemeSwitch } from "@ayme-dev/design-system/components/theme-switch";
import { Tip } from "@ayme-dev/design-system/components/tip";
import { usePortalContainer } from "@ayme-dev/design-system/lib/portal-container";
import { cn } from "@ayme-dev/design-system/lib/utils";

import type { Layout, ThemePreference } from "../domain/preferences";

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
      <AymeMark className="h-4.5 w-5.5 flex-none" />
      <h2 className="text-sm font-semibold">ayme</h2>
      <span className="flex-1" />
      <ThemeSwitch theme={theme} onChange={onThemeChange} />
      {onLayoutChange && (
        <LayoutMenu layout={layout} onChange={onLayoutChange} />
      )}
      {onCollapse && (
        <Tip label="Collapse inspector">
          <Button
            ref={collapseRef}
            type="button"
            variant="quiet"
            size="icon-sm"
            aria-label="Collapse inspector"
            aria-expanded
            onClick={onCollapse}
          >
            <MinusIcon />
          </Button>
        </Tip>
      )}
      {fullscreen && (
        <Tip label={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}>
          <Button
            type="button"
            variant="quiet"
            size="icon-sm"
            aria-label={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
            onClick={fullscreen.onToggle}
          >
            {fullscreen.active ? <Minimize2Icon /> : <Maximize2Icon />}
          </Button>
        </Tip>
      )}
    </header>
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
            buttonVariants({ variant: "quiet", size: "icon-sm" }),
            "w-auto gap-0.5 pr-1 pl-1.5 aria-expanded:bg-muted aria-expanded:text-foreground"
          )}
        >
          <Icon />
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
