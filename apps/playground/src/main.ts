import { createApp } from "vue";
import { mountInspectorWithPort } from "@ayme-dev/inspector";
import App from "./App.vue";
import { trackToolRuns } from "./analytics";
import { hostFailure } from "./host/failure";
import { startPlaygroundHost } from "./host/host";
import { letRunsThroughInspector } from "./host/runsThroughInspector";
import "./style.css";

createApp(App).mount("#app");
startPlaygroundHost().then(
  ({ inspector, runs }) => {
    mountInspectorWithPort(inspector);
    letRunsThroughInspector(runs);
    trackToolRuns(runs);
  },
  (error: unknown) => {
    hostFailure.value = error instanceof Error ? error.message : String(error);
  }
);
