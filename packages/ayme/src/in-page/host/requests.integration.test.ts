import { EventEmitter } from "node:events";

import type { Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import { followRequests } from "./requests";

// What a host tells of a page's requests, over a page that sends the events
// Playwright does.

const page = () => {
  const events = new EventEmitter();
  const top = {};
  const request = (resourceType: string, frame: object = top) => ({
    resourceType: () => resourceType,
    frame: () => frame,
  });
  return {
    page: Object.assign(events, { mainFrame: () => top }) as unknown as Page,
    listeners: () => events.eventNames(),
    request,
    starts: (it: object) => events.emit("request", it),
    isAnswered: (it: object) => events.emit("response", { request: () => it }),
    fails: (it: object) => events.emit("requestfailed", it),
  };
};
const told = () => {
  const open: boolean[] = [];
  return {
    open,
    tell: (is: boolean) => {
      open.push(is);
      return Promise.resolve();
    },
  };
};
const heard = () => new Promise((resolve) => setImmediate(resolve));

describe("followRequests", () => {
  it.each(["fetch", "xhr", "script"])(
    "tells of a %s that starts, and that none is open once it is answered",
    async (type) => {
      const { page: followed, request, starts, isAnswered } = page();
      const { open, tell } = told();
      followRequests(followed, tell);
      const sent = request(type);

      starts(sent);
      await heard();
      isAnswered(sent);
      await heard();

      expect(open).toEqual([true, false]);
    }
  );

  it("tells that one is still open while another was answered, until that one failed", async () => {
    const { page: followed, request, starts, isAnswered, fails } = page();
    const { open, tell } = told();
    followRequests(followed, tell);
    const [first, second] = [request("fetch"), request("fetch")];

    starts(first);
    await heard();
    starts(second);
    await heard();
    isAnswered(first);
    await heard();
    fails(second);
    await heard();

    expect(open).toEqual([true, true, true, false]);
  });

  it("says nothing of another kind of request, a frame's, or one that started before", async () => {
    const { page: followed, request, starts, isAnswered, fails } = page();
    const { open, tell } = told();
    followRequests(followed, tell);

    for (const other of [
      request("image"),
      request("document"),
      request("fetch", {}),
    ]) {
      starts(other);
      isAnswered(other);
    }
    fails(request("fetch"));
    await heard();

    expect(open).toEqual([]);
  });

  it("follows a request without a frame, as Playwright Lite's", async () => {
    const { page: followed, starts } = page();
    const { open, tell } = told();
    followRequests(followed, tell);

    starts({ resourceType: () => "fetch" });
    await heard();

    expect(open).toEqual([true]);
  });

  it("tells one thing at a time, and then how things stand", async () => {
    const { page: followed, request, starts, isAnswered } = page();
    const answers: (() => void)[] = [];
    const tell = vi.fn<(open: boolean) => Promise<void>>(
      () => new Promise((resolve) => answers.push(resolve))
    );
    followRequests(followed, tell);
    const sent = request("fetch");

    starts(sent);
    starts(request("fetch"));
    isAnswered(sent);
    expect(tell.mock.calls).toEqual([[true]]);
    answers[0]!();
    await heard();

    expect(tell.mock.calls).toEqual([[true], [true]]);
  });

  it("goes on after a document that could not be told", async () => {
    const { page: followed, request, starts, isAnswered } = page();
    const tell = vi
      .fn<(open: boolean) => Promise<void>>()
      .mockRejectedValueOnce(new Error("Execution context was destroyed"))
      .mockResolvedValue();
    followRequests(followed, tell);
    const sent = request("fetch");

    starts(sent);
    await heard();
    isAnswered(sent);
    await heard();

    expect(tell.mock.calls).toEqual([[true], [false]]);
  });

  it("listens to the page no longer once it is told to stop", () => {
    const { page: followed, listeners } = page();
    const stop = followRequests(followed, told().tell);
    expect(listeners()).toEqual(["request", "response", "requestfailed"]);

    stop();

    expect(listeners()).toEqual([]);
  });
});
