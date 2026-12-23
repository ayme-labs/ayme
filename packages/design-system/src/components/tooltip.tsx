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
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content> &
  Pick<React.ComponentProps<typeof TooltipPrimitive.Portal>, "container">) {
  const providedContainer = usePortalContainer();
  return (
    <TooltipPrimitive.Portal container={container ?? providedContainer}>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          // A tooltip that opens at once, because another just showed, skips its entrance.
          // Reduced motion keeps the fade and drops the slide and the zoom.
          "z-50 w-fit max-w-64 origin-(--radix-tooltip-content-transform-origin) rounded-md bg-foreground px-2 py-1 text-xs text-balance text-background motion-safe:data-[side=bottom]:slide-in-from-top-2 motion-safe:data-[side=left]:slide-in-from-right-2 motion-safe:data-[side=right]:slide-in-from-left-2 motion-safe:data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 motion-safe:data-[state=closed]:zoom-out-95 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 motion-safe:data-[state=delayed-open]:zoom-in-95",
          className
        )}
        {...props}
      >
        {children}
        {/* eslint-disable-next-line shadcn/no-arbitrary-values -- upstream shadcn's arrow offset, half its size and 2px past the edge, which no scale value expresses. */}
        <TooltipPrimitive.Arrow className="z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-xs bg-foreground fill-foreground" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
