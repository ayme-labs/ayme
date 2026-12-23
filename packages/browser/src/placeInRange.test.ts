import { expect, it } from "vitest";

import { placeInRange, SUPPORTED_PLAYWRIGHT } from "./index";

it("places a version against the supported range by its minor", () => {
  const [major, floorMinor] = SUPPORTED_PLAYWRIGHT.floor.split(".");
  const lastMinor = SUPPORTED_PLAYWRIGHT.lastVerified.split(".")[1];

  expect(placeInRange(`${major}.${Number(floorMinor) - 1}.9`)).toBe("below");
  expect(placeInRange(`${SUPPORTED_PLAYWRIGHT.floor}.0`)).toBe("within");
  expect(placeInRange(`${SUPPORTED_PLAYWRIGHT.lastVerified}.7`)).toBe("within");
  expect(placeInRange(`${major}.${Number(lastMinor) + 1}.0`)).toBe("above");
  expect(placeInRange(`${Number(major) + 1}.0.0`)).toBe("above");
  expect(placeInRange(`${Number(major) - 1}.99.0`)).toBe("below");
});
