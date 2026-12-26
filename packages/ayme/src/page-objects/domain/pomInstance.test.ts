import { describe, expect, it } from "vitest";

import {
  absenceRefusal,
  availabilityOf,
  combinedAvailability,
  sameInstance,
  type ObservedPomRoot,
  type PomInstanceObservation,
} from "./pomInstance";
import { assertAvailable } from "../../page-state/domain";
import type { PomManifest } from "../../shared";

// Unit tests: one Page Object instance's Action Availability (ADR-0062),
// from hand-written observations, without a page or a runtime.

let minted = 0;
const element = () => `s_${++minted}`;

const root = (overrides: Partial<ObservedPomRoot> = {}): ObservedPomRoot => ({
  ref: element(),
  present: true,
  available: true,
  ...overrides,
});

const instance = (
  overrides: Partial<PomInstanceObservation> = {}
): PomInstanceObservation => {
  const observedRoot = "root" in overrides ? overrides.root : root();
  return {
    path: "items[0]",
    instance: {},
    className: "Item",
    present: observedRoot?.present ?? true,
    root: observedRoot,
    memberFailures: new Map(),
    predicates: new Map(),
    ...overrides,
  };
};

describe("one instance's availability", () => {
  it("is available on a present, reachable root without a predicate", () => {
    expect(availabilityOf(instance(), "archive")).toEqual({
      present: true,
      available: true,
    });
  });

  it("is absent while its root is not on the page, whatever its predicate said", () => {
    const predicates = new Map([["archive", { available: true }]]);
    expect(
      availabilityOf(
        instance({
          root: root({ ref: undefined, present: false, available: false }),
          predicates,
        }),
        "archive"
      )
    ).toEqual({ present: false, available: false });
  });

  it("is obstructed while a click would not reach its root, before its predicate", () => {
    const predicates = new Map([
      ["archive", { available: false, reason: "Archived already" }],
    ]);
    expect(
      availabilityOf(
        instance({
          root: root({ available: false }),
          predicates,
        }),
        "archive"
      )
    ).toEqual({
      present: true,
      available: false,
      reason: "a click would not reach it",
    });
  });

  it("names what is in the way by the role and name the probe gave it", () => {
    const obstructed = instance({
      root: root({ available: false, inTheWay: 'dialog "Delete"' }),
    });

    expect(availabilityOf(obstructed, "archive")).toEqual({
      present: true,
      available: false,
      reason: 'a click would not reach it; dialog "Delete" is in the way',
    });
  });

  it("takes its predicate's answer and reason, per action", () => {
    const observed = instance({
      predicates: new Map([
        ["archive", { available: false, reason: "Archived already" }],
        ["rename", { available: false }],
        ["open", { available: true }],
      ]),
    });
    expect(availabilityOf(observed, "archive")).toEqual({
      present: true,
      available: false,
      reason: "Archived already",
    });
    expect(availabilityOf(observed, "rename")).toEqual({
      present: true,
      available: false,
      reason: undefined,
    });
    expect(availabilityOf(observed, "open")).toMatchObject({
      available: true,
    });
  });

  it("is always present for a Page Object without a declared root", () => {
    expect(availabilityOf(instance({ root: undefined }), "open")).toEqual({
      present: true,
      available: true,
    });
  });
});

describe("a tool's availability over its instances", () => {
  it("is available while any instance is, else the first present one's reason", () => {
    const absent = { present: false, available: false };
    const blocked = { present: true, available: false, reason: "Busy" };
    expect(
      combinedAvailability([
        absent,
        blocked,
        { present: true, available: true },
      ])
    ).toEqual({ present: true, available: true });
    expect(combinedAvailability([absent, blocked])).toEqual(blocked);
    expect(combinedAvailability([absent])).toEqual(absent);
    expect(combinedAvailability([])).toEqual(absent);
  });
});

describe("the refusal of a tool whose Page Object Code threw", () => {
  const say = (
    toolName: string,
    availability: Parameters<typeof assertAvailable>[1]
  ) => {
    try {
      assertAvailable(toolName, availability);
    } catch (error) {
      return (error as Error).message;
    }
    return undefined;
  };
  const unavailable = { present: true, available: false };

  it("leaves out the tool's own name where its reason begins with it, and keeps the path of a nested one", () => {
    expect(
      say("Item.archive", {
        ...unavailable,
        reason: "Item.archive: Error in its available predicate: Error: x.",
      })
    ).toBe(
      "Item.archive is unavailable: Error in its available predicate: Error: x."
    );
    expect(
      say("Cart.save", {
        ...unavailable,
        reason: "Shop.cart.save: Error in its available predicate: Error: x.",
      })
    ).toBe(
      "Cart.save is unavailable: Shop.cart.save: Error in its available predicate: Error: x."
    );
  });

  it("keeps a reason that only starts with the tool's name, and one that is not about Page Object Code", () => {
    expect(
      say("Item.archive", {
        ...unavailable,
        reason: "Item.archived: already",
      })
    ).toBe("Item.archive is unavailable: Item.archived: already.");
  });

  it("says why an absent tool's Page Object is absent when it has a reason, closed as it is", () => {
    expect(
      say("Item.archive", {
        present: false,
        available: false,
        reason:
          "Item: Error in its present predicate: Error: x. (ayme/Item.ts:3)",
      })
    ).toBe(
      "Item.archive is unavailable: Item: Error in its present predicate: Error: x. (ayme/Item.ts:3)"
    );
  });
});

describe("why a tool's Page Object is absent", () => {
  const manifest: PomManifest = {
    className: "Shop",
    members: [
      {
        memberName: "cart",
        kind: "component",
        access: "getter",
        componentClassName: "Cart",
        collection: false,
      },
      { memberName: "banner", kind: "locator", access: "getter" },
      {
        memberName: "again",
        kind: "component",
        access: "getter",
        componentClassName: "Shop",
        collection: false,
      },
    ],
    components: [
      {
        className: "Cart",
        members: [
          {
            memberName: "lines",
            kind: "component",
            access: "method",
            componentClassName: "Line",
            collection: true,
          },
        ],
        tools: [],
      },
      { className: "Line", members: [], tools: [] },
      { className: "Other", members: [], tools: [] },
    ],
    tools: [],
  };
  const threw = (className: string, where: string): PomInstanceObservation =>
    instance({
      className,
      present: false,
      root: undefined,
      threw: { where, what: "present", error: "Error: x" },
    });
  const registrationOf = (...instances: PomInstanceObservation[]) => [
    { manifest, instances },
  ];

  it("is the sentence of the present or root predicate of its own Page Object that threw", () => {
    expect(
      absenceRefusal("Cart", registrationOf(threw("Cart", "Shop.cart")))
    ).toBe("Shop.cart: Error in its present predicate: Error: x.");
  });

  it("is that of an ancestor that holds the class, through its members, however deep", () => {
    expect(absenceRefusal("Line", registrationOf(threw("Shop", "Shop")))).toBe(
      "Shop: Error in its present predicate: Error: x."
    );
    expect(
      absenceRefusal("Line", registrationOf(threw("Cart", "Shop.cart")))
    ).toBe("Shop.cart: Error in its present predicate: Error: x.");
  });

  it("is that of a getter or a method of an ancestor that threw giving the class, and no other member's", () => {
    const memberFailed = (memberName: string) =>
      instance({
        className: "Cart",
        memberFailures: new Map([
          [
            memberName,
            {
              where: `Shop.cart.${memberName}`,
              what: "method",
              error: "Error: y",
            },
          ],
        ]),
      });

    expect(absenceRefusal("Line", registrationOf(memberFailed("lines")))).toBe(
      "Shop.cart.lines: Error in its method: Error: y."
    );
    expect(
      absenceRefusal("Line", registrationOf(memberFailed("missing")))
    ).toBeUndefined();
    expect(
      absenceRefusal(
        "Line",
        registrationOf(
          instance({
            className: "Shop",
            memberFailures: new Map([
              [
                "banner",
                { where: "Shop.banner", what: "getter", error: "Error: z" },
              ],
            ]),
          })
        )
      )
    ).toBeUndefined();
  });

  it("is nothing for a class that was observed on its own and is simply absent, though an ancestor that could hold it threw", () => {
    const own = {
      manifest: { ...manifest, className: "Cart", members: [], components: [] },
      instances: [
        instance({ className: "Cart", present: false, root: undefined }),
      ],
    };
    const shop = { manifest, instances: [threw("Shop", "Shop")] };

    expect(absenceRefusal("Cart", [own, shop])).toBeUndefined();
    expect(absenceRefusal("Cart", [shop, own])).toBeUndefined();
  });

  it("is the sentence of an ancestor that threw for a class observed only as a nested member, absent, as it is when none of it was observed", () => {
    const nested = instance({
      className: "Cart",
      present: false,
      root: undefined,
    });

    expect(
      absenceRefusal("Cart", registrationOf(nested, threw("Shop", "Shop")))
    ).toBe("Shop: Error in its present predicate: Error: x.");
  });

  it("is nothing for a class registered on its own whose Page Object is not on the page, though an ancestor that could hold it threw", () => {
    const own = {
      manifest: { ...manifest, className: "Cart", members: [], components: [] },
      instances: [],
    };
    const shop = { manifest, instances: [threw("Shop", "Shop")] };

    expect(absenceRefusal("Cart", [own, shop])).toBeUndefined();
  });

  it("is the sentence of the class's own failure when it was observed on its own and its predicate threw", () => {
    const own = { manifest, instances: [threw("Cart", "Cart")] };
    const shop = { manifest, instances: [threw("Shop", "Shop")] };

    expect(absenceRefusal("Cart", [shop, own])).toBe(
      "Cart: Error in its present predicate: Error: x."
    );
  });

  it("is nothing when the Page Object Code that threw is of a class that does not hold it, or none threw", () => {
    expect(
      absenceRefusal("Cart", registrationOf(threw("Other", "Other")))
    ).toBeUndefined();
    expect(
      absenceRefusal("Cart", registrationOf(instance({ className: "Shop" })))
    ).toBeUndefined();
    expect(
      absenceRefusal("Cart", [{ manifest, instances: undefined }])
    ).toBeUndefined();
    expect(absenceRefusal("Cart", [])).toBeUndefined();
  });

  it("is not led in circles by classes that hold each other, or lost by one the manifest does not describe", () => {
    const circular: PomManifest = {
      ...manifest,
      members: [
        ...manifest.members,
        {
          memberName: "gone",
          kind: "component",
          access: "getter",
          componentClassName: "NotDescribed",
          collection: false,
        },
      ],
    };

    expect(
      absenceRefusal("Other", [
        { manifest: circular, instances: [threw("Shop", "Shop")] },
      ])
    ).toBeUndefined();
  });

  it("looks in every registration, and stops at the first that explains it", () => {
    const quiet = { manifest, instances: [instance({ className: "Shop" })] };
    const broken = { manifest, instances: [threw("Cart", "Shop.cart")] };

    expect(absenceRefusal("Cart", [quiet, broken])).toBe(
      "Shop.cart: Error in its present predicate: Error: x."
    );
  });
});

describe("refusing an unavailable tool's call", () => {
  // The whole message: `toThrow(string)` would accept a trailing "?." too.
  const refusal = (availability: Parameters<typeof assertAvailable>[1]) => {
    try {
      assertAvailable("Panel.remove", availability);
    } catch (error) {
      return (error as Error).message;
    }
    return undefined;
  };

  it.each([
    ["Busy", "Panel.remove is unavailable: Busy."],
    ["Not ready.", "Panel.remove is unavailable: Not ready."],
    ["Signed in?", "Panel.remove is unavailable: Signed in?"],
    ["Stop!", "Panel.remove is unavailable: Stop!"],
  ])("closes the reason %j as a sentence once", (reason, message) => {
    expect(refusal({ present: true, available: false, reason })).toBe(message);
  });

  it("ends without a reason when there is none", () => {
    expect(refusal({ present: true, available: false })).toBe(
      "Panel.remove is unavailable."
    );
    expect(refusal({ present: false, available: false })).toBe(
      "Panel.remove is unavailable: its Page Object is not on the page."
    );
  });
});

describe("whether two observations of an instance found the same facts", () => {
  const sameRoot = root();
  const threw = (error: string) =>
    instance({
      root: sameRoot,
      threw: { where: "Item", what: "present", error },
    });

  it("differ when the Page Object Code that threw says something new", () => {
    expect(
      sameInstance(threw("store is undefined"), threw("store is null"))
    ).toBe(false);
    expect(
      sameInstance(instance({ root: sameRoot }), threw("store is null"))
    ).toBe(false);
  });

  it("differ when a child's getter or an availability predicate started or stopped throwing, or says something new", () => {
    const failure = (what: "getter" | "available", error: string) => ({
      where: "Item.rows",
      what,
      error,
    });
    const member = (error?: string) =>
      instance({
        root: sameRoot,
        memberFailures: new Map(
          error ? [["rows", failure("getter", error)]] : []
        ),
      });
    const predicate = (error?: string) =>
      instance({
        root: sameRoot,
        predicates: new Map([
          [
            "save",
            error
              ? { available: false, failure: failure("available", error) }
              : { available: false },
          ],
        ]),
      });

    expect(sameInstance(member(), member("no rows"))).toBe(false);
    expect(sameInstance(member("no rows"), member("no list"))).toBe(false);
    expect(sameInstance(member("no rows"), member("no rows"))).toBe(true);
    expect(sameInstance(predicate(), predicate("no store"))).toBe(false);
    expect(sameInstance(predicate("no store"), predicate("no cart"))).toBe(
      false
    );
    expect(sameInstance(predicate("no store"), predicate("no store"))).toBe(
      true
    );
  });

  it("agree when it says the same, though it threw again", () => {
    expect(sameInstance(threw("store is null"), threw("store is null"))).toBe(
      true
    );
  });
});
