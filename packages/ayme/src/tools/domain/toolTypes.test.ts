import { expectTypeOf, it } from "vitest";
import type { Handover } from "../../shared";
import type { Ayme } from "../../runtime";
import type { BuiltInCaller, Caller } from "../../index";

// Type checks only: the calls never run.
const run = (() => Promise.resolve()) as unknown as Ayme["tools"]["run"];

it("checks built-in tool inputs and results by name", () => {
  expectTypeOf(run("goal", { goal: "Save", maxSteps: 3 })).toEqualTypeOf<
    Promise<Handover>
  >();
  expectTypeOf(
    run("goal", {
      goal: "Add an item called Milk",
      maxSteps: 3,
      values: { "item name": "Milk", quantity: 2 },
    })
  ).toEqualTypeOf<Promise<Handover>>();
  // @ts-expect-error a Goal Value is a string or a number, not a boolean.
  void run("goal", { goal: "Save", maxSteps: 3, values: { confirm: true } });
  // @ts-expect-error goal requires maxSteps.
  void run("goal", { goal: "Save" });
});

it("accepts any other name as (string, object) and resolves with unknown", () => {
  expectTypeOf(run("TodoPage.addTodo", { title: "Milk" })).toEqualTypeOf<
    Promise<unknown>
  >();
  const name: string = "TodoPage.addTodo";
  expectTypeOf(run(name, { anything: true })).toEqualTypeOf<Promise<unknown>>();
  // @ts-expect-error the input is an object.
  void run("TodoPage.addTodo", "Milk");
});

it("takes any Caller name as by, keeping the built-in names for suggestions", () => {
  void run("page_objects", {}, { by: "inspector" });
  void run("page_objects", {}, { by: "support-assistant" });
  void run("TodoPage.addTodo", { title: "Milk" }, {});
  // @ts-expect-error a Caller name is a string.
  void run("page_objects", {}, { by: 1 });
  expectTypeOf<BuiltInCaller>().toEqualTypeOf<"app" | "webmcp" | "inspector">();
  // The literals survive beside any other string, so editors offer them.
  expectTypeOf<Extract<Caller, BuiltInCaller>>().toEqualTypeOf<
    "app" | "webmcp" | "inspector"
  >();
  expectTypeOf<string>().toExtend<Caller>();
});
