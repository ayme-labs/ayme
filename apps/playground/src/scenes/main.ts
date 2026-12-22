import { createApp } from "vue";
import { mountInspectorWithPort } from "@ayme-dev/inspector";
import { startHost } from "../host/host";
import SceneDemo from "./SceneDemo.vue";
import { guarded, hosted, type Scene } from "./scene";

export async function startScene(scene: Scene) {
  document.title = "My list";
  createApp(SceneDemo, { scene }).mount("#app");
  if (!hosted) return;
  const pageObjects = guarded
    ? (await import("../../scenes/guarded/ayme/page-objects")).default
    : (await import("../../scenes/plain/ayme/page-objects")).default;
  const { inspector } = await startHost(pageObjects);
  mountInspectorWithPort(inspector, { layout: "right" });
}
