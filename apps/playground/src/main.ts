import { createApp } from "vue";
import { mountInspectorWithPort } from "@ayme-dev/inspector";
import App from "./App.vue";
import { trackToolRuns } from "./analytics";
import { hostFailure } from "./host/failure";
import { startPlaygroundHost } from "./host/host";
import { startScene } from "./scenes/main";
import { scene } from "./scenes/scene";
import "./style.css";

if (scene) void startScene(scene);
else startPlayground();

function startPlayground() {
  createApp(App).mount("#app");
  startPlaygroundHost().then(
    ({ inspector, runs }) => {
      // Docked right from 1100px, where the 640px dock leaves the demo the
      // room it needs, a phone's width of about 360px; narrower, it floats.
      mountInspectorWithPort(
        inspector,
        window.innerWidth >= 1100 ? { layout: "right" } : {}
      );
      trackToolRuns(runs);
    },
    (error: unknown) => {
      hostFailure.value =
        error instanceof Error ? error.message : String(error);
    }
  );
}
