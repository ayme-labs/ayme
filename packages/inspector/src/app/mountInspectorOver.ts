import {
  EXCLUDE_ATTRIBUTE,
  HIT_TEST_THROUGH_ATTRIBUTE,
  type InspectorContract,
} from "@ayme-dev/ayme/inspector";

import { renderInspector } from "./renderInspector";
import type { Layout } from "../panel/domain";
import {
  exposeInspectorShadowRoot,
  replaceInspectorTransport,
} from "../shared/infrastructure";

/** The page's one Inspector panel. */
let mounted: { disposeUi(): void } | undefined;

/**
 * Mounts the panel fed by `transport` as the page's one Inspector until it
 * is disposed; disposal puts back the client served before. Throws while
 * another panel is mounted: its Runs and the new one's would read whichever
 * client was served last.
 */
export function mountInspectorOver(
  transport: InspectorContract,
  layout?: Layout
) {
  if (mounted)
    throw new Error("The Inspector is already mounted in this page.");
  // The panel shares the page's document, so it sees the page change: not
  // `external`.
  const { host, shadowRoot } = attachInspectorHost();
  const restoreClient = replaceInspectorTransport(runsThrough(transport, host));
  const unmountUi = renderInspector(shadowRoot, { layout });
  const instance = {
    disposeUi() {
      unmountUi();
      host.remove();
      restoreClient();
    },
  };
  mounted = instance;
  return {
    dispose() {
      // Disposed already: another panel may be the page's one by now.
      if (mounted !== instance) return;
      // Still the page's until the client is back: a panel mounted during the
      // unmount would keep the outgoing client as the one to restore.
      instance.disposeUi();
      mounted = undefined;
    },
  };
}

/**
 * `transport`, with `host` inert while a Run it was asked for runs, so the
 * Run's clicks reach the page under the panel, as on a phone, where the
 * floating panel covers the app. The panel's styles keep `pointer-events`
 * out of the page's reach; hit testing passes an inert element by. Marked
 * before `runTool` is sent, so before the Run's first action, and cleared
 * once it answers, which it does after the Run ended or failed.
 */
function runsThrough(
  transport: InspectorContract,
  host: HTMLElement
): InspectorContract {
  let running = 0;
  const follow = () => host.toggleAttribute("inert", running > 0);
  return {
    ...transport,
    async runTool(request) {
      running += 1;
      follow();
      try {
        return await transport.runTool(request);
      } finally {
        running -= 1;
        follow();
      }
    },
  };
}

/** The element the Inspector's panel renders in, added to the page. */
function attachInspectorHost() {
  // A custom element name, so the page's `div` rules and queries miss the
  // host. It needs no registration to host a shadow root.
  const host = document.createElement("ayme-inspector");
  host.dataset.aymeInspectorHost = "";
  host.style.pointerEvents = "none";
  // Closed, so the host page's locators never match the Inspector's own
  // text, and marked as an excluded subtree, so the capture and Reach of the
  // engine the page hosts leave it out. Tests reach the root through the
  // hook.
  // Stryker disable next-line StringLiteral: equivalent, the mark is the attribute itself, which its selector matches whatever its value.
  host.setAttribute(EXCLUDE_ATTRIBUTE, "");
  // Reach looks through the panel, as a Run's click does while it is inert.
  // Stryker disable next-line StringLiteral: equivalent, the opt-in is the attribute itself, whatever its value.
  host.setAttribute(HIT_TEST_THROUGH_ATTRIBUTE, "");
  const shadowRoot = host.attachShadow({ mode: "closed" });
  exposeInspectorShadowRoot(host, shadowRoot);
  document.body.append(host);
  return { host, shadowRoot };
}
