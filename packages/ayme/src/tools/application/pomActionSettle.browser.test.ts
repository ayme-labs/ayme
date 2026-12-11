import { afterEach, describe, expect, it } from "vitest";

import { runContext } from "../../../testing/agentCalls.testSupport";
import {
  createAymeRuntime,
  createPage,
  listAvailablePomTools,
  probeRegisteredPomMembers,
  registerPageObject,
} from "../../page-objects/infrastructure";
import { registerCompiledPom } from "../../page-objects/application";

// The Settled Page wait a Page Object Action's answer reports, in Chromium:
// the page's changes after the action are waited for, up to a limit.

/** Runs `ButtonPage.press`, which clicks `#button`, as an agent's call. */
async function pressButton(): Promise<unknown> {
  const page = createPage();
  class ButtonPage {
    constructor(readonly page: ReturnType<typeof createPage>) {}
    async press() {
      await this.page.locator("#button").click();
    }
  }
  registerCompiledPom(ButtonPage, {
    className: "ButtonPage",
    members: [],
    components: [],
    tools: [
      {
        methodName: "press",
        toolName: "ButtonPage.press",
        description: "Press the button.",
        parameters: [],
        returnPoms: [],
      },
    ],
  });
  const runtime = createAymeRuntime(page);
  try {
    registerPageObject(ButtonPage, new ButtonPage(page));
    await probeRegisteredPomMembers();
    const tool = listAvailablePomTools().find(
      ({ name }) => name === "ButtonPage.press"
    );
    if (!tool) throw new Error("Expected the press tool.");
    return await tool.execute({}, runContext());
  } finally {
    runtime.dispose();
  }
}

describe("A Page Object Action's Settled Page wait in Chromium", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("waits for a delayed change to an attribute alone before it answers settled", async () => {
    document.body.innerHTML = '<button id="button">Press</button>';
    const button = document.querySelector("#button")!;
    button.addEventListener("click", () => {
      window.setTimeout(() => button.setAttribute("aria-label", "One"), 150);
      window.setTimeout(() => button.setAttribute("aria-label", "Two"), 300);
    });

    const answer = await pressButton();

    expect(answer).toEqual({ settled: true });
    expect(button.getAttribute("aria-label")).toBe("Two");
  });

  it("answers not settled when the page never stops changing", async () => {
    document.body.innerHTML = '<button id="button">Press</button>';
    let interval: number | undefined;
    document.querySelector("#button")!.addEventListener("click", () => {
      interval = window.setInterval(() => {
        const marker = document.createElement("span");
        marker.textContent = "x";
        document.body.append(marker);
      }, 50);
    });

    try {
      expect(await pressButton()).toEqual({ settled: false });
    } finally {
      window.clearInterval(interval);
    }
  });
});
