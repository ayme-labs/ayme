import { describe, expect, it, vi } from "vitest";

import {
  observePageObjects,
  replacePageObjects,
  type PageObjectConstructor,
} from "../internal";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../testing/nodeHost.testSupport";

// A Session swaps a rebuild's Page Object classes in on its Node Host with
// `replacePageObjects`: all at once, or not at all.

useChromium();

/**
 * A compiled class named `className`, as a build loads it: its constructor
 * runs `made`, and each of its `tools` records `version` in `calls`.
 */
function build(
  className: string,
  version: string,
  calls: string[],
  {
    tools = ["open"],
    made = () => {},
  }: { tools?: string[]; made?: () => void } = {}
): PageObjectConstructor {
  const Model = {
    [className]: class {
      constructor() {
        made();
      }
    },
  }[className]!;
  for (const tool of tools)
    Object.defineProperty(Model.prototype, tool, {
      value() {
        calls.push(`${className}.${tool} ${version}`);
      },
    });
  return compiled(Model, {
    className,
    members: [],
    tools: tools.map((tool) => ({
      methodName: tool,
      toolName: `${className}.${tool}`,
      description: `${tool} the ${className}.`,
      parameters: [],
    })),
    components: [],
  });
}

const pageObjectToolNames = (host: NodeHost) =>
  host.tools
    .list()
    .map(({ name }) => name)
    .filter((name) => name !== "page_objects")
    .sort();

describe("a Node Host's Page Objects replaced by a rebuild", () => {
  it("replaces them all at once, and its subscribers hear of it once", async () => {
    const calls: string[] = [];
    const running = [build("Shop", "v1", calls), build("Cart", "v1", calls)];
    const host = await hostOn(await pageShowing("<main>Shop</main>"), running);
    await observePageObjects(host);
    const rebuilt = [
      build("Shop", "v2", calls, { tools: ["open", "close"] }),
      build("Cart", "v2", calls),
    ];
    const heard = vi.fn();
    host.tools.subscribe(heard);

    replacePageObjects(host, running, rebuilt);
    // The swap is one change; the observation after it then lists the
    // rebuilt classes' tools as it reads each on the page.
    expect(heard).toHaveBeenCalledOnce();
    await observePageObjects(host);

    expect(pageObjectToolNames(host)).toEqual([
      "Cart.open",
      "Shop.close",
      "Shop.open",
    ]);
    await host.tools.run("Shop.open", {} as never);
    await host.tools.run("Cart.open", {} as never);
    expect(calls).toEqual(["Shop.open v2", "Cart.open v2"]);
  });

  it("changes nothing when a rebuilt class cannot be made, also once another was", async () => {
    const calls: string[] = [];
    const running = [build("Shop", "v1", calls), build("Cart", "v1", calls)];
    const host = await hostOn(await pageShowing("<main>Shop</main>"), running);
    await observePageObjects(host);
    const made = vi.fn();
    const rebuilt = [
      build("Shop", "v2", calls, { tools: ["open", "close"], made }),
      build("Cart", "v2", calls, {
        made: () => {
          throw new Error("Cart could not be made.");
        },
      }),
    ];
    const heard = vi.fn();
    host.tools.subscribe(heard);

    expect(() => replacePageObjects(host, running, rebuilt)).toThrow(
      "Cart could not be made."
    );
    await observePageObjects(host);

    expect(made).toHaveBeenCalledOnce();
    expect(heard).not.toHaveBeenCalled();
    expect(pageObjectToolNames(host)).toEqual(["Cart.open", "Shop.open"]);
    await host.tools.run("Shop.open", {} as never);
    expect(calls).toEqual(["Shop.open v1"]);
  });
});
