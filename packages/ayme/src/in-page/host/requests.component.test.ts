import { createPage } from "@ayme-dev/playwright-lite";
import { expect, it, vi } from "vitest";

import { followRequests } from "./requests";

// Playwright Lite's requests have no `frame()`: a host in the page itself,
// as the playground's, still hears of them.

it("tells of a fetch of the page over Playwright Lite, and of its answer", async () => {
  let answer!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    () => new Promise<Response>((resolve) => (answer = resolve))
  );
  const open: boolean[] = [];
  const stop = followRequests(createPage(), (is) => {
    open.push(is);
    return Promise.resolve();
  });

  try {
    const response = fetch("/orders");
    await vi.waitFor(() => expect(open).toEqual([true]));
    answer(new Response("[]"));
    await response;

    await vi.waitFor(() => expect(open).toEqual([true, false]));
  } finally {
    stop();
    vi.unstubAllGlobals();
  }
});
