import { describe, expect, it } from "vitest";

import { toolbarBridge } from "../server/infrastructure";
import {
  stockOptionsOf,
  windowSeen,
  type RecorderOptions,
} from "./startRecorder";

// What `startRecorder` asks of the stock adapter, from the caller's options:
// each decided here, apart from launching anything.

const attach: RecorderOptions["browser"] = {
  attach: { cdpEndpoint: "http://127.0.0.1:9222" },
};

describe("what the stock adapter is asked for", () => {
  const bridge = toolbarBridge();
  const kit = { script: "the script", bridge };
  const shown = { script: "the script", answer: bridge.answer };

  it("attaches to the running browser, with the toolbar when there is one", () => {
    expect(
      stockOptionsOf({ projectDir: "/p", browser: attach }, undefined, kit)
    ).toEqual({
      projectDir: "/p",
      cdpEndpoint: "http://127.0.0.1:9222",
      toolbar: shown,
    });
    expect(
      stockOptionsOf(
        { projectDir: "/p", browser: attach },
        undefined,
        undefined
      )
    ).toEqual({
      projectDir: "/p",
      cdpEndpoint: "http://127.0.0.1:9222",
      toolbar: undefined,
    });
  });

  it("launches a browser on the URL, headed unless told, with the window's address", () => {
    const options: RecorderOptions = {
      projectDir: "/p",
      browser: { launch: { url: "http://shop.test/" } },
    };

    expect(stockOptionsOf(options, "http://127.0.0.1:53124/", kit)).toEqual({
      projectDir: "/p",
      url: "http://shop.test/",
      headless: false,
      debugPort: undefined,
      windowUrl: "http://127.0.0.1:53124/",
      toolbar: shown,
    });
  });

  it("opens the page blank to start recording, when asked", () => {
    expect(
      stockOptionsOf(
        {
          projectDir: "/p",
          browser: {
            launch: { url: "http://shop.test/", startRecording: true },
          },
        },
        undefined,
        undefined
      )
    ).toEqual({
      projectDir: "/p",
      url: "http://shop.test/",
      headless: false,
      debugPort: undefined,
      startRecording: true,
      windowUrl: undefined,
      toolbar: undefined,
    });
  });

  it("launches without a window, on a debug port, when asked", () => {
    expect(
      stockOptionsOf(
        {
          projectDir: "/p",
          browser: {
            launch: {
              url: "http://shop.test/",
              headless: true,
              debugPort: 9333,
            },
          },
        },
        undefined,
        undefined
      )
    ).toEqual({
      projectDir: "/p",
      url: "http://shop.test/",
      headless: true,
      debugPort: 9333,
      windowUrl: undefined,
      toolbar: undefined,
    });
  });
});

describe("whether a person sees the window the browser opens", () => {
  it("is so for a launched browser, unless it is headless or the recorder attached to it", () => {
    const launch = (headless?: boolean): RecorderOptions => ({
      projectDir: "/p",
      browser: { launch: { url: "http://shop.test/", headless } },
    });

    expect(windowSeen(launch())).toBe(true);
    expect(windowSeen(launch(false))).toBe(true);
    expect(windowSeen(launch(true))).toBe(false);
    expect(windowSeen({ projectDir: "/p", browser: attach })).toBe(false);
  });
});
