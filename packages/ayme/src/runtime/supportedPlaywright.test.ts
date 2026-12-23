import { expect, it } from "vitest";

import { refuseOlderPlaywright } from "./supportedPlaywright";

const range = ">=1.62 <1.67";

it.each(["1.62.0", "1.62.1", "1.66.0", "1.67.0-alpha-2026-12-23", "2.0.0"])(
  "takes Playwright %s",
  (version) => {
    expect(() => refuseOlderPlaywright(version, range)).not.toThrow();
  }
);

it.each(["1.61.2", "1.9.0", "1.58.0-alpha-1", "0.70.0"])(
  "refuses Playwright %s, and says what to install",
  (version) => {
    expect(() => refuseOlderPlaywright(version, range)).toThrow(
      `ayme does not support Playwright ${version}. Update the project's Playwright, for example with: npm install -D "@playwright/test@>=1.62 <1.67"`
    );
  }
);
