import type { Page, Request, Response } from "@playwright/test";

/**
 * What an action can start that changes the page once it is answered. Not a
 * document: a full load ends the action. Not an image, a font or a
 * stylesheet: they change no Page Object. A script, since a route's code
 * loads as one.
 */
const awaited = new Set(["fetch", "xhr", "script"]);

/**
 * Tells `tell`, one call at a time, whether a request the page started since
 * now is still unanswered, each time one starts or is answered, until the
 * returned function is called.
 *
 * A request counts as answered with its response, not once its body is read:
 * a `fetch` whose body the page never reads never finishes. One that started
 * earlier, such as a long poll, is not the action's. The page's own polling
 * that starts meanwhile cannot be told apart, and counts.
 */
export function followRequests(
  page: Page,
  tell: (open: boolean) => Promise<void>
): () => void {
  const open = new Set<Request>();
  let telling = false;
  let due = false;

  async function changed(): Promise<void> {
    due = true;
    if (telling) return;
    telling = true;
    while (due) {
      due = false;
      // The document it was for is gone: nothing waits in it.
      await tell(open.size > 0).catch(() => {});
    }
    telling = false;
  }

  const started = (request: Request) => {
    if (!awaited.has(request.resourceType()) || !inTopDocument(page, request))
      return;
    open.add(request);
    void changed();
  };
  const ended = (request: Request) => {
    if (open.delete(request)) void changed();
  };
  const answered = (response: Response) => ended(response.request());

  page.on("request", started);
  page.on("response", answered);
  page.on("requestfailed", ended);
  return () => {
    page.off("request", started);
    page.off("response", answered);
    page.off("requestfailed", ended);
  };
}

/** Whether the page's own document sent `request`: ayme reads no frame's. */
function inTopDocument(page: Page, request: Request): boolean {
  // Playwright Lite has no `frame()`, and reports the page's own only.
  const { frame } = request as { frame?: unknown };
  return typeof frame !== "function" || request.frame() === page.mainFrame();
}
