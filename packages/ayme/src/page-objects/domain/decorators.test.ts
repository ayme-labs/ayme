import { describe, expect, it } from "vitest";

import { ayme } from "../../index";
import { memberPathOf, noteRegisteredPageObject } from "../../runs/domain";
import { availabilityPredicateOf, modelOption } from "./rawPageObjectCode";

// Vitest does not compile decorator syntax, so these tests apply the
// decorators as each decorator mode calls them. The build integration's
// fixtures type-check the syntax in standard mode, and the packed-consumer
// test in legacy mode.
class Page {
  greet() {
    return "Hello.";
  }
}

const greet = Object.getOwnPropertyDescriptor(Page.prototype, "greet")!;
const classContext = {
  kind: "class",
  name: "Page",
} as ClassDecoratorContext<typeof Page>;
const methodContext = {
  kind: "method",
  name: "greet",
} as ClassMethodDecoratorContext<Page, () => string>;

describe("@ayme", () => {
  it("leaves the class unchanged in the bare form", () => {
    expect(ayme(Page)).toBeUndefined();
    expect(ayme(Page, classContext)).toBeUndefined();
  });

  it("returns a decorator that leaves the class unchanged in the options form", () => {
    const decorate = ayme({ description: "A page that greets." });

    expect(decorate(Page)).toBeUndefined();
    expect(decorate(Page, classContext)).toBeUndefined();
  });
});

describe("@ayme({ root, present }) stacked", () => {
  it("keeps the predicates each decorator supplied", () => {
    class Stacked {}
    const root = () => undefined as never;
    const present = () => true;
    ayme({ present })(Stacked, classContext as never);
    ayme({ root, present: undefined })(Stacked, classContext as never);

    expect(modelOption(Stacked, "root")).toBe(root);
    expect(modelOption(Stacked, "present")).toBe(present);
  });
});

describe("@ayme.action", () => {
  it("leaves the method unchanged in the bare form", () => {
    expect(ayme.action(Page.prototype, "greet", greet)).toBeUndefined();
    expect(ayme.action(Page.prototype.greet, methodContext)).toBeUndefined();
  });

  it.each([[undefined], [{}], [{ description: "Greet someone." }]])(
    "returns a decorator that leaves the method unchanged in the options form %j",
    (options) => {
      const decorate = ayme.action(options);

      expect(decorate(Page.prototype, "greet", greet)).toBeUndefined();
      expect(decorate(Page.prototype.greet, methodContext)).toBeUndefined();
      expect(new Page().greet()).toBe("Hello.");
    }
  );
});

describe("@ayme.action({ available })", () => {
  const canGreet = (self: Page) => self.greet() === "Hello." || "Not now";

  it("keeps the predicate for the method in both decorator modes", () => {
    class Legacy {
      greet() {
        return "Hello.";
      }
    }
    class Standard {
      greet() {
        return "Hello.";
      }
    }
    const legacyGreet = Object.getOwnPropertyDescriptor(
      Legacy.prototype,
      "greet"
    )!;

    expect(
      ayme.action({ available: canGreet })(
        Legacy.prototype,
        "greet",
        legacyGreet
      )
    ).toBeUndefined();
    expect(
      ayme.action({ available: canGreet })(
        Standard.prototype.greet,
        methodContext as ClassMethodDecoratorContext<Standard, () => string>
      )
    ).toBeUndefined();

    expect(availabilityPredicateOf(Legacy.prototype.greet)).toBe(canGreet);
    expect(availabilityPredicateOf(new Standard().greet)).toBe(canGreet);
    expect(new Legacy().greet()).toBe("Hello.");
  });

  it("keeps no predicate for an action without one", () => {
    class Plain {
      greet() {
        return "Hello.";
      }
    }
    ayme.action({ description: "Greet someone." })(
      Plain.prototype,
      "greet",
      Object.getOwnPropertyDescriptor(Plain.prototype, "greet")!
    );

    expect(availabilityPredicateOf(Plain.prototype.greet)).toBeUndefined();
    expect(availabilityPredicateOf(undefined)).toBeUndefined();
  });
});

class Parts {
  readonly field = { part: "field" };
  get getter() {
    return { part: "getter" };
  }
  items() {
    return [{ part: "item" }];
  }
}

const getter = Object.getOwnPropertyDescriptor(Parts.prototype, "getter")!;
const items = Object.getOwnPropertyDescriptor(Parts.prototype, "items")!;
const fieldContext = {
  kind: "field",
  name: "field",
} as ClassFieldDecoratorContext<Parts, object>;
const getterContext = {
  kind: "getter",
  name: "getter",
} as ClassGetterDecoratorContext<Parts, object>;
const itemsContext = {
  kind: "method",
  name: "items",
} as ClassMethodDecoratorContext<Parts, () => object[]>;

/** A registered Parts, which the paths of what its members hand out start from. */
function registeredParts() {
  const parts = new Parts();
  noteRegisteredPageObject(parts, "Parts");
  return parts;
}

/** The decorator `marker` in its bare form, or its options form with `options`. */
const forms = [
  ["bare", (marker: "child" | "collection") => ayme[marker]],
  [
    "options",
    (marker: "child" | "collection") =>
      ayme[marker]({ description: "The part." }),
  ],
] as const;

describe.each(["child", "collection"] as const)("@ayme.%s", (marker) => {
  describe.each(forms)("in the %s form", (_, decoratorOf) => {
    it("keeps a getter's value, noted as read from it, in legacy mode", () => {
      const descriptor = { ...getter };
      expect(
        decoratorOf(marker)(Parts.prototype, "getter", descriptor)
      ).toBeUndefined();
      const value = descriptor.get!.call(registeredParts()) as object;

      expect(value).toEqual({ part: "getter" });
      expect(memberPathOf(value)).toBe("Parts.getter");
    });

    it("keeps a getter's value, noted as read from it, in standard mode", () => {
      const replaced = decoratorOf(marker)(
        getter.get!,
        getterContext
      ) as unknown as () => object;
      const value = replaced.call(registeredParts());

      expect(value).toEqual({ part: "getter" });
      expect(memberPathOf(value)).toBe("Parts.getter");
    });

    it("keeps a field's value, noted as read from it, in standard mode", () => {
      const initialize = decoratorOf(marker)(
        undefined,
        fieldContext
      ) as unknown as (this: Parts, value: object) => object;
      const value = initialize.call(registeredParts(), { part: "field" });

      expect(value).toEqual({ part: "field" });
      expect(memberPathOf(value)).toBe("Parts.field");
    });

    it("leaves a field in legacy mode, which only its descriptor-less key reaches", () => {
      expect(decoratorOf(marker)(Parts.prototype, "field")).toBeUndefined();
      expect(new Parts().field).toEqual({ part: "field" });
    });
  });
});

describe("@ayme.collection on a method", () => {
  it.each(forms)(
    "keeps what the method returns, each element noted at its index, in the %s form",
    (_, decoratorOf) => {
      // The forms' union type has only the overloads both markers share.
      const collection = decoratorOf("collection") as (
        ...args: unknown[]
      ) => unknown;
      const descriptor = { ...items };
      collection(Parts.prototype, "items", descriptor);
      const replaced = collection(items.value, itemsContext) as () => object[];

      for (const read of [descriptor.value as () => object[], replaced]) {
        const [item] = read.call(registeredParts());
        expect(item).toEqual({ part: "item" });
        expect(memberPathOf(item!)).toBe("Parts.items[0]");
      }
    }
  );
});
