import { afterEach, expect, it } from "vitest";

import { lookAtPageStateForDocument } from "./pageState";
import { createPage } from "../../page-objects/infrastructure";
import { createAyme } from "../../runtime";

let stop = () => {};
afterEach(() => {
  stop();
  document.body.innerHTML = "";
});

it("reads the page once the look's ready resolves", async () => {
  document.body.innerHTML = `<main><button>Act</button></main>`;
  stop = createAyme({ pageFactory: () => createPage() }).start();
  let release!: () => void;
  let asked!: () => void;
  const readyAsked = new Promise<void>((resolve) => (asked = resolve));
  const ready = () => {
    asked();
    return new Promise<void>((resolve) => (release = resolve));
  };

  const look = lookAtPageStateForDocument(document, ready);
  await readyAsked;
  document
    .querySelector("main")!
    .insertAdjacentHTML("beforeend", `<button>Later</button>`);
  release();

  expect((await look).text).toMatch(/button "Later"/);
});
