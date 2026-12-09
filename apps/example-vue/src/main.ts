import { createApp, defineAsyncComponent } from "vue";
import { initializeWebMCPPolyfill } from "@mcp-b/webmcp-polyfill";
// The page base class matches the URL with URLPattern, which older browsers
// lack.
import "urlpattern-polyfill";
import App from "./App.vue";
import CounterRoute from "./counter/CounterRoute.vue";
import OtherRoute from "./counter/OtherRoute.vue";
import "./style.css";

initializeWebMCPPolyfill();

// The playground is the app at its base path. `counter` and `other` are the
// pages of the shared framework certification, which browse as full page
// loads; the app has no router.
const routes: Record<string, typeof App> = {
  counter: CounterRoute,
  other: OtherRoute,
};

// The run harness's goal pages that need Page Objects, under `harness/`, on
// the dev server only as well.
const harnessRoutes: Record<string, typeof App> = import.meta.env.DEV
  ? {
      "harness/create-menu": defineAsyncComponent(
        () => import("./harness/CreateMenuRoute.vue")
      ),
    }
  : {};

export function startExampleApp() {
  window.__AYME_VUE_ACTIONS__ = [];
  const route = location.pathname.slice(import.meta.env.BASE_URL.length);
  return createApp(routes[route] ?? harnessRoutes[route] ?? App).mount("#app");
}

startExampleApp();
