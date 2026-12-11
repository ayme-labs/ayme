import { EXCLUDE_ATTRIBUTE } from "@ayme-dev/ayme/inspector";

import type { InspectorContract } from "@ayme-dev/ayme/inspector";

import { renderInspector } from "./renderInspector";
import type { Layout } from "../panel/domain";
import {
  exposeInspectorShadowRoot,
  inspectorClient,
  replaceInspectorTransport,
} from "../shared/infrastructure";

export type InspectorOptions = {
  /**
   * Asks the runtime for Demo Mode while the panel is mounted: it pauses
   * before each action and shows a cue where a click lands, for every call,
   * whoever makes it. Off by default: calls run at full speed.
   */
  demo?: boolean;
  /**
   * Dogfooding: mounts the panel in an open shadow root, so the runtime's
   * page state and locators see it like any part of the page. With the
   * Inspector's own Page Object registered, agents drive the panel through
   * Page Object Tools. Off by default: the root is closed and the panel
   * stays out of what agents see.
   */
  dogfood?: boolean;
};

type MountedInspector = {
  references: number;
  disposeUi: () => void;
  /** Mounted over a transport of its own, which no other mount shares. */
  ownTransport?: true;
};

/** The page's one Inspector panel, whichever entry mounted it. */
let mounted: MountedInspector | undefined;

const alreadyMounted = () =>
  new Error("The Inspector is already mounted in this page.");

/**
 * Mounts the Inspector once per document; each call returns its own dispose.
 * The first of overlapping mounts decides `demo` and `dogfood`. Demo Mode
 * is the runtime's: the panel only asks for it. Throws while a panel with a
 * transport of its own is mounted.
 */
export function mountInspector(options: InspectorOptions = {}) {
  if (mounted?.ownTransport) throw alreadyMounted();
  if (!mounted) {
    const { host, shadowRoot } = attachInspectorHost(options);
    const unmountUi = renderInspector(shadowRoot);
    const askForDemo = (on: boolean) =>
      void inspectorClient()
        .demo(on)
        .catch(() => {});
    if (options.demo) askForDemo(true);
    mounted = {
      references: 0,
      disposeUi() {
        if (options.demo) askForDemo(false);
        unmountUi();
        host.remove();
      },
    };
  }

  const instance = mounted;
  instance.references += 1;
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      instance.references -= 1;
      if (instance.references !== 0 || mounted !== instance) return;
      instance.disposeUi();
      mounted = undefined;
    },
  };
}

/**
 * Mounts the panel fed by `transport`, without the Connections pill, as the
 * page's one Inspector until it is disposed; disposal puts back the client
 * served before. Throws while another panel is mounted: its Runs and the
 * new one's would read whichever client was served last.
 */
export function mountInspectorOver(
  transport: InspectorContract,
  { layout }: { layout?: Layout } = {}
) {
  if (mounted) throw alreadyMounted();
  // The panel shares the page's document, so it sees the page change as the
  // inline panel does: not `external`.
  const { host, shadowRoot } = attachInspectorHost();
  const restoreClient = replaceInspectorTransport(runsThrough(transport, host));
  const unmountUi = renderInspector(shadowRoot, { connections: false, layout });
  const instance: MountedInspector = {
    references: 1,
    ownTransport: true,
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
function attachInspectorHost({ dogfood = false } = {}) {
  // A custom element name, so the page's `div` rules and queries miss the
  // host. It needs no registration to host a shadow root.
  const host = document.createElement("ayme-inspector");
  host.dataset.aymeInspectorHost = "";
  host.style.pointerEvents = "none";
  // Closed, so the host page's locators never match the Inspector's own
  // text, and marked as an excluded subtree, so the runtime's capture and
  // Reach leave it out. Tests reach the root through the
  // hook. Open and unmarked when dogfooding: the runtime's page state keeps
  // it then.
  if (!dogfood) host.setAttribute(EXCLUDE_ATTRIBUTE, "");
  const shadowRoot = host.attachShadow({ mode: dogfood ? "open" : "closed" });
  exposeInspectorShadowRoot(host, shadowRoot);
  document.body.append(host);
  return { host, shadowRoot };
}
