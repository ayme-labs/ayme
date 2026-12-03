"use client";

import * as React from "react";
import { Tooltip as TooltipPrimitive } from "radix-ui";

import { usePortalContainer } from "@ayme-dev/design-system/lib/portal-container";
import { cn } from "@ayme-dev/design-system/lib/utils";

/**
 * Times every tooltip under it together: after one has shown, the next opens
 * at once. Unlike upstream shadcn, `Tooltip` does not wrap itself in one, so
 * a surface mounts a single provider at its root; each tooltip with its own
 * provider would wait the full delay every time.
 */
function TooltipProvider({
  delayDuration = 500,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  );
}

/**
 * `disabled` keeps the tooltip closed, even when `open`, without unmounting
 * its trigger, and drops what the pointer and focus asked for meanwhile, so
 * it opens only when next asked once enabled. Unlike upstream shadcn, the
 * open state is held here, so Radix tells its own changes as they happen.
 */
function Tooltip({
  disabled = false,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  delayDuration,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root> & {
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  React.useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  return (
    <TooltipPrimitive.Root
      data-slot="tooltip"
      open={!disabled && (openProp ?? open)}
      onOpenChange={(next) => {
        setOpen(next && !disabled);
        onOpenChange?.(next);
      }}
      // A pointer that rests on it while disabled starts Radix's delayed
      // open; this delay keeps that from opening it once enabled.
      {...(disabled
        ? { delayDuration: neverDelay }
        : delayDuration === undefined
          ? {}
          : { delayDuration })}
      {...props}
    />
  );
}

/** Longer than any pointer rests: the most `setTimeout` takes. */
const neverDelay = 2 ** 31 - 1;

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

function TooltipContent({
  className,
  sideOffset = 4,
  container,
  onEscapeKeyDown,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content> &
  Pick<React.ComponentProps<typeof TooltipPrimitive.Portal>, "container">) {
  const providedContainer = usePortalContainer();
  const portalContainer = container ?? providedContainer;
  return (
    <TooltipPrimitive.Portal container={portalContainer}>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        onEscapeKeyDown={(event) => {
          onEscapeKeyDown?.(event);
          if (!pressedWithin(event, portalContainer)) leaveUncancelled(event);
        }}
        className={cn(
          // A tooltip that opens at once, because another just showed, skips its entrance.
          "z-50 w-fit max-w-64 origin-(--radix-tooltip-content-transform-origin) rounded-md bg-foreground px-2 py-1 text-xs text-balance text-background data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95",
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

/**
 * Whether a key was pressed inside the shadow root a tooltip portals into.
 * Listeners outside a closed root see none of its nodes in the event's
 * path, but they see its host. Outside a shadow root, the whole document
 * is the tooltip's surface.
 */
function pressedWithin(
  event: KeyboardEvent,
  container: Element | DocumentFragment | null | undefined
) {
  const root = container?.getRootNode();
  return (
    !(root instanceof ShadowRoot) || event.composedPath().includes(root.host)
  );
}

/**
 * Radix closes an open tooltip on Escape pressed anywhere in the document,
 * and cancels that Escape right after this handler. Pressed outside the
 * tooltip's shadow root, the key belongs to the page around it, such as its
 * own autocomplete: Radix's one call to `preventDefault` is swallowed and
 * gives the event its own method back, so the tooltip still closes and the
 * page's listeners cancel the key or not, as they would without it.
 */
function leaveUncancelled(event: KeyboardEvent) {
  if (event.defaultPrevented) return;
  Object.defineProperty(event, "preventDefault", {
    configurable: true,
    value: () => {
      delete (event as { preventDefault?: unknown }).preventDefault;
    },
  });
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
