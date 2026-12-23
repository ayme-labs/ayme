import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { APIResponse, Page } from "@playwright/test";
import { describe, expect, it, onTestFinished } from "vitest";

import { observePageObjects } from "../../internal";
import {
  compiled,
  hostOn,
  pageShowing,
  testOrigin,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

useChromium();

/** A Page Object with one action, `Name.act`, returning what `act` returns. */
function returning(
  className: string,
  act: (page: Page) => unknown,
  returnPoms?: string[]
) {
  const Model = class {
    constructor(readonly page: Page) {}
    act() {
      return act(this.page);
    }
  };
  Object.defineProperty(Model, "name", { value: className });
  return compiled(Model, {
    className,
    members: [],
    components: [],
    tools: [
      {
        methodName: "act",
        toolName: `${className}.act`,
        description: "Act.",
        parameters: [],
        // The compiler writes it only for an action that may return one.
        ...(returnPoms && { returnPoms }),
      },
    ],
  });
}

/** The agent's answer to `Model.act` on a page showing some content. */
async function answerOf(Model: ReturnType<typeof returning>) {
  const page = await pageShowing('<div id="app"><span>Content</span></div>');
  const ayme = await hostOn(page, [Model]);
  await observePageObjects(ayme);
  return ayme.tools.run(`${Model.name}.act`, {});
}

describe("Page Object Action results", () => {
  it("returns a JSON value under result from a Page Object Action", async () => {
    expect(
      await answerOf(returning("CounterPage", () => ({ total: 42 })))
    ).toEqual({ settled: true, result: { total: 42 } });
  });

  it("leaves out the undefined fields of a returned value, as JSON does", async () => {
    expect(
      await answerOf(
        returning("ContactPage", () => ({
          name: "Ada",
          address: { city: "London", zip: undefined },
          tags: undefined,
        }))
      )
    ).toStrictEqual({
      settled: true,
      result: { name: "Ada", address: { city: "London" } },
    });
  });

  it("shows an undefined item of a returned array as null, as JSON does, so the others keep their places", async () => {
    expect(
      await answerOf(returning("ScoresPage", () => [1, undefined, 3]))
    ).toEqual({ settled: true, result: [1, null, 3] });
  });

  it("prints a returned value that holds a page element as Node does", async () => {
    expect(
      await answerOf(
        returning("LocatorPage", (page) => ({
          name: "Ada",
          rows: [{ nested: page.locator("div") }],
        }))
      )
    ).toEqual({
      settled: true,
      resultText: "{ name: 'Ada', rows: [ { nested: locator('div') } ] }",
    });
  });

  it("names a returned Page, and a Page Object that holds one, instead of printing their insides", async () => {
    class SavedDialog {
      constructor(readonly page: Page) {}
    }
    expect(
      await answerOf(
        returning("OpeningPage", (page) => ({
          name: "Ada",
          page,
          dialog: new SavedDialog(page),
        }))
      )
    ).toEqual({
      settled: true,
      resultText: "{ name: 'Ada', page: [Page], dialog: [SavedDialog] }",
    });
  });

  it("names a Response, a Request, an APIRequestContext, a BrowserContext and a Browser by their class alone, so none shows a header or a cookie", async () => {
    class Visit {
      constructor(readonly seen: object) {}
    }
    const { resultText } = await answerOf(
      returning("VisitPage", async (page) => {
        await page
          .context()
          .addCookies([{ name: "sid", value: "SECRET", url: testOrigin }]);
        await page.route(testOrigin, (route) =>
          route.fulfill({ headers: { "Set-Cookie": "sid=SECRET" } })
        );
        const response = (await page.goto(testOrigin))!;
        return {
          response,
          list: [response.request(), page.request],
          context: page.context(),
          browser: page.context().browser(),
          visit: new Visit({ response }),
        };
      })
    );

    expect(resultText).toBe(
      [
        "{",
        "  response: [Response],",
        "  list: [ [Request], [APIRequestContext] ],",
        "  context: [BrowserContext],",
        "  browser: [Browser],",
        "  visit: [Visit]",
        "}",
      ].join("\n")
    );
  });

  it("shows the status of a returned APIResponse, and no header of it to the agent or in the Run log", async () => {
    class SignedIn {
      constructor(readonly response: APIResponse) {}
    }
    const server = createServer((_, response) => {
      response.setHeader("Set-Cookie", "sid=SECRET");
      response.end();
    }).listen(0, "127.0.0.1");
    onTestFinished(() => void server.close());
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const LoginPage = returning("LoginPage", async (page) => {
      const response = await page.request.post(`http://127.0.0.1:${port}/`);
      return { response, list: [response], signedIn: new SignedIn(response) };
    });
    const ayme = await hostOn(await pageShowing(""), [LoginPage]);
    await observePageObjects(ayme);

    const answer = await ayme.tools.run("LoginPage.act", {});

    expect(answer).toEqual({
      settled: true,
      resultText: [
        "{",
        "  response: APIResponse: 200 OK,",
        "  list: [ APIResponse: 200 OK ],",
        "  signedIn: [SignedIn]",
        "}",
      ].join("\n"),
    });
    const [run] = ayme.runs.list().slice(-1);
    expect(run).toMatchObject({ tool: "LoginPage.act", result: answer });
    expect(JSON.stringify(ayme.runs.list())).not.toContain("SECRET");
  });

  it("prints the message of an error an action caught and returned, without its stack", async () => {
    expect(
      await answerOf(
        returning("SavingPage", async (page) => {
          const error: unknown = await page
            .locator("button")
            .click({ timeout: 1 })
            .catch((error: unknown) => error);
          return { saved: false, error };
        })
      )
    ).toEqual({
      settled: true,
      resultText: expect.stringMatching(
        /^\{\n {2}saved: false,\n {2}error: \[TimeoutError: locator\.click: Timeout 1ms exceeded\.(?!.*\n\s+at )/s
      ),
    });
  });

  it("prints what is not JSON in a value an action that may return a Page Object returned instead", async () => {
    expect(
      await answerOf(
        returning("SignInPage", () => ({ at: new Date(0) }), ["AccountPage"])
      )
    ).toEqual({
      settled: true,
      resultText: "{ at: 1970-01-01T00:00:00.000Z }",
    });
  });

  it("leaves out, without a word, a Page Object the action is declared to return", async () => {
    class ChildComponent {
      constructor(readonly name: string) {}
    }
    expect(
      await answerOf(
        returning("ReturningPage", () => new ChildComponent("widget"), [
          "ChildComponent",
        ])
      )
    ).toEqual({ settled: true });
  });
});
