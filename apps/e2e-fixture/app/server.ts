// The shop both fixtures run on, this one and e2e-fixture-playwright.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const page = readFileSync(new URL("shop.html", import.meta.url));
const port = Number(process.env.PORT ?? 4173);
createServer((request, response) => {
  response.setHeader("content-type", "text/html; charset=utf-8");
  if (request.url?.startsWith("/help"))
    return response.end("<title>Help</title><h1>Help</h1>");
  response.end(page);
}).listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}`));
