import { fileURLToPath, URL } from "node:url";

import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";

import { compilePageObjects } from "./vite/compilePageObjects";
import { googleTagManager } from "./vite/googleTagManager";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => ({
  // The deploy builds it once for each address it is served from.
  base: process.env.VITE_BASE_PATH ?? "/",
  build: {
    rollupOptions: {
      // The page, and the document of the Inspector's frame beside the demo.
      input: [here("index.html"), here("inspector.html")],
    },
  },
  plugins: [
    vue(),
    tailwindcss(),
    compilePageObjects(),
    // Only the build ayme.dev serves at /playground/ sets VITE_GTM_ID.
    googleTagManager(loadEnv(mode, process.cwd(), "VITE_").VITE_GTM_ID),
  ],
  resolve: {
    alias: {
      "@": here("./src"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 4190,
    strictPort: true,
  },
}));
