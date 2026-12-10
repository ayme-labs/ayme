import { createApp } from "vue";
import App from "./App.vue";
import { trackToolRuns } from "./analytics";
import { hostFailure } from "./host/failure";
import { startPlaygroundHost } from "./host/host";
import { inspectorWireHost, WIRE_KEY } from "./host/inspectorWire";
import "./style.css";

createApp(App).mount("#app");
const host = startPlaygroundHost();
// Set in the task that mounted the frame, before its script can run, so its
// first connection finds the wire.
(window as unknown as Record<string, unknown>)[WIRE_KEY] = inspectorWireHost(
  host.then(({ inspector }) => inspector)
);
host.then(
  ({ runs }) => trackToolRuns(runs),
  (error: unknown) => {
    hostFailure.value = error instanceof Error ? error.message : String(error);
  }
);
