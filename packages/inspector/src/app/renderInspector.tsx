import type { ComponentProps, ComponentType, ReactNode } from "react";

import { renderInShadowRoot } from "../shared/infrastructure";
import { InspectorApp } from "./InspectorApp";

/**
 * Renders the Inspector, with `options` as `InspectorApp` reads them, into a
 * shadow root with its compiled stylesheet. React and the stylesheet stay
 * inside the shadow root, and the host's own React, if any, is untouched;
 * the one style the host document gets is the docked panel's room, which
 * `useHostReservation` adds to its head and removes.
 */
export function renderInspector(
  shadowRoot: ShadowRoot,
  options: ComponentProps<typeof InspectorApp> = {},
  /** SPIKE (one window): what a Session's window puts around the app. */
  Around?: ComponentType<{ children: ReactNode }>
) {
  const app = <InspectorApp {...options} />;
  return renderInShadowRoot(shadowRoot, Around ? <Around>{app}</Around> : app);
}
