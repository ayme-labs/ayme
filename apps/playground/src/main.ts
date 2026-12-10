import { createApp } from "vue";
// The page base class matches the URL with URLPattern, which older browsers
// lack.
import "urlpattern-polyfill";
import App from "./App.vue";
import { trackToolRuns } from "./analytics";
import { startPlaygroundHost } from "./host/host";
import { inspectorWireHost, WIRE_KEY } from "./host/inspectorWire";
import "./style.css";

/** What is not the demo: the page around it, the code view and the
 * Inspector's frame. */
const NOT_THE_DEMO = "[data-site-chrome]";

createApp(App).mount("#app");
const host = startPlaygroundHost(NOT_THE_DEMO);
// Set in the task that mounted the frame, before its script can run, so its
// first request finds the wire.
(window as unknown as Record<string, unknown>)[WIRE_KEY] = inspectorWireHost(
  host.then(({ inspector }) => inspector)
);
void host.then(({ runs }) => trackToolRuns(runs));
