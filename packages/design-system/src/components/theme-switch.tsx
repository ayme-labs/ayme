import { MonitorIcon, MoonIcon, SunIcon, type LucideIcon } from "lucide-react";

import { Button } from "@ayme-dev/design-system/components/button";
import { Tip } from "@ayme-dev/design-system/components/tip";

type ThemePreference = "system" | "light" | "dark";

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
      <Button
        type="button"
        variant="quiet"
        size="icon-sm"
        aria-label={name}
        onClick={() => onChange(next)}
      >
        <Icon />
      </Button>
    </Tip>
  );
}

export { ThemeSwitch, type ThemePreference };
