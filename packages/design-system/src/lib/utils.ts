import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The durations and eases tokens.css adds to the theme, which tailwind-merge
// does not read, so that a caller's duration or ease replaces a component's.
const twMerge = extendTailwindMerge({
  extend: {
    theme: { ease: ["drawer", "spring"] },
    classGroups: {
      duration: [{ duration: ["fast", "normal", "slow", "spring"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
