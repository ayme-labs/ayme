import { expect, it } from "vitest";

import { navigatedToInvalidUrl } from "./index";

it.each([
  [
    "a refused navigation to a relative URL, whatever call made it,",
    'page.apply: Protocol error (Page.navigate): Cannot navigate to invalid URL\nCall log:\n  - navigating to "/shop.html", waiting until "load"\n',
    true,
  ],
  [
    "a refused navigation to a broken full URL, which a baseURL would not mend,",
    'page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL\nCall log:\n  - navigating to "http://localhost:undefined/shop.html", waiting until "load"\n',
    false,
  ],
  [
    "another navigation failure",
    "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:1/",
    false,
  ],
])("tells %s from the text of its error", (_, message, refused) => {
  expect(navigatedToInvalidUrl(message)).toBe(refused);
});
