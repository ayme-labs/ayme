import { expect, it } from "vitest";

import { failureOf } from "./nodeHostWebMcp";

it("gives a thrown Error's own message, without its stack", () => {
  expect(
    failureOf({
      invocationId: "1",
      status: "Error",
      errorText: "",
      exception: {
        className: "Error",
        description:
          "Error: The trip has no stops to remove.\n    at execute (http://localhost/:6:27)",
      },
    })
  ).toBe("The trip has no stops to remove.");
});

it("keeps the name of any other error class, which says what went wrong", () => {
  expect(
    failureOf({
      invocationId: "1",
      status: "Error",
      exception: {
        className: "TypeError",
        description: "TypeError: stops.push is not a function\n    at execute",
      },
    })
  ).toBe("TypeError: stops.push is not a function");
});

it("falls back to the browser's error text, then to a reason of its own", () => {
  expect(
    failureOf({
      invocationId: "1",
      status: "Error",
      errorText: "Invalid input",
    })
  ).toBe("Invalid input");
  expect(failureOf({ invocationId: "1", status: "Error" })).toBe(
    "The tool failed."
  );
});

it("says a canceled call was canceled", () => {
  expect(failureOf({ invocationId: "1", status: "Canceled" })).toBe(
    "The call was canceled."
  );
});
