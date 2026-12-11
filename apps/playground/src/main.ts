import { createApp } from "vue";
import { mountInspectorWithPort } from "@ayme-dev/inspector";
import App from "./App.vue";
import { trackToolRuns } from "./analytics";
import { hostFailure } from "./host/failure";
import { startPlaygroundHost } from "./host/host";
import "./style.css";

createApp(App).mount("#app");
startPlaygroundHost().then(
  ({ inspector, runs }) => {
    // Docked right from 1100px: the demo keeps about a phone's width, 360px,
    // beside the 640px the dock first opens at; narrower, the panel floats.
    mountInspectorWithPort(
      inspector,
      window.innerWidth >= 1100 ? { layout: "right" } : {}
    );
    trackToolRuns(runs);
  },
  (error: unknown) => {
    hostFailure.value = error instanceof Error ? error.message : String(error);
  }
);
