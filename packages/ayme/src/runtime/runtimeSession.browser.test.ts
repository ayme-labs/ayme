import { afterEach, describe, expect, it, vi } from "vitest";
import { createPage, createAyme, type CustomTool, type Ayme } from "../index";
import { saveButtonRef } from "../../testing/publication.testSupport";

describe("the public runtime session in Chromium", () => {
  let stop: (() => void) | undefined;

  afterEach(() => {
    stop?.();
    stop = undefined;
    document.body.innerHTML = "";
  });

  it("runs a Custom Tool with a caller page factory, without publication or a driver", async () => {
    document.body.innerHTML = `<main><button>Save changes</button></main>`;
    expect("modelContext" in document).toBe(false);
    const highlight: CustomTool = {
      name: "highlight_element",
      description: "Highlight one element on the page.",
      async execute({ locator }) {
        await locator.evaluate((element) =>
          element.classList.add("highlighted")
        );
        return null;
      },
    };
    const pageFactory = vi.fn(() => createPage({ actionTimeout: 500 }));
    const session: Ayme = createAyme({
      pageFactory,
      customTools: [highlight],
    });
    expect(pageFactory).not.toHaveBeenCalled();
    expect(session.webMCP.publicationStatus.state).toBe("disabled");

    stop = session.start();
    expect(pageFactory).toHaveBeenCalledOnce();
    await session.tools.run("highlight_element", {
      ref: await saveButtonRef(),
    });

    expect(
      document.querySelector("button")?.classList.contains("highlighted")
    ).toBe(true);
    expect(pageFactory).toHaveBeenCalledOnce();
    expect(session.webMCP.publicationStatus.state).toBe("disabled");
    expect("modelContext" in document).toBe(false);
  });
});
