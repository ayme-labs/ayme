import { appendFileSync } from "node:fs";
import type { Connect, Plugin } from "vite";

/** SPIKE: appends what the scenes page tells it to the file SCENE_LOG names. */
export function sceneLog(): Plugin {
  const record: Connect.NextHandleFunction = (request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      if (process.env.SCENE_LOG)
        appendFileSync(process.env.SCENE_LOG, `${body}\n`);
      response.statusCode = 204;
      response.end();
    });
  };
  return {
    name: "scene-log",
    configureServer: ({ middlewares }) =>
      void middlewares.use("/__scene-log", record),
    configurePreviewServer: ({ middlewares }) =>
      void middlewares.use("/__scene-log", record),
  };
}
