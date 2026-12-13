// Serves the playground's builds at the addresses they are deployed to:
// the GitHub Pages build at /ayme/, and ayme.dev's at /playground/, which
// ayme.dev also serves without the trailing slash, and with no redirect.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const [port, ...builds] = process.argv.slice(2);
/** Each base path, such as `/ayme/`, and the folder of its build. */
const served = builds.map((build) => {
  const [base, folder] = build.split("=") as [string, string];
  return { base, folder };
});

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

function fileOf(path: string): string | undefined {
  for (const { base, folder } of served) {
    if (path !== base.slice(0, -1) && !path.startsWith(base)) continue;
    const inBuild = normalize(path.slice(base.length)).replace(
      /^(\.\.\/)+/,
      ""
    );
    return join(
      folder,
      inBuild === "" || inBuild === "." ? "index.html" : inBuild
    );
  }
  return undefined;
}

createServer((request, response) => {
  const file = fileOf(new URL(request.url ?? "/", "http://host").pathname);
  if (file === undefined) return response.writeHead(404).end();
  readFile(file).then(
    (body) => {
      response.writeHead(200, {
        "content-type": types[extname(file)] ?? "application/octet-stream",
      });
      response.end(body);
    },
    () => response.writeHead(404).end()
  );
}).listen(Number(port), "127.0.0.1");
