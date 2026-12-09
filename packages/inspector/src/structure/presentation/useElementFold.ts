import { useState } from "react";

/** Whether a root's element shows under its Page Object: folded until opened. */
export function useElementFold() {
  const [open, setOpen] = useState(false);
  return { open, onToggle: () => setOpen((shown) => !shown) };
}
