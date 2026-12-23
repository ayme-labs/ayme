import {
  AYME_LOGO_FILL,
  AYME_LOGO_PATH,
  AYME_LOGO_VIEWBOX,
} from "@ayme-dev/design-system/logo";
import { cn } from "@ayme-dev/design-system/lib/utils";

const tones = {
  // The brand colour is too dark to read on a dark panel.
  panel: "dark:fill-foreground",
  "on-primary": "fill-primary-foreground",
};

/**
 * The ayme mark. On a panel it has the brand colour in light and the text's
 * in dark; on the primary colour it is white (a CSS fill outranks the SVG
 * attribute). `className` sizes it.
 */
function AymeMark({
  tone = "panel",
  className,
}: {
  tone?: keyof typeof tones;
  className?: string;
}) {
  return (
    <svg
      className={cn(tones[tone], className)}
      viewBox={AYME_LOGO_VIEWBOX}
      fill={AYME_LOGO_FILL}
      aria-hidden="true"
      focusable="false"
    >
      <path d={AYME_LOGO_PATH} />
    </svg>
  );
}

export { AymeMark };
