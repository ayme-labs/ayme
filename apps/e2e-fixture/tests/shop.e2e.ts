import { expect } from "e2e";

import { test } from "./fixtures";

test("a product added from the list shows in the basket", async ({
  app,
  shop,
  basket,
}) => {
  await app.open();
  const [, tea] = await shop.products();
  await tea!.addToBasket({ times: 2 });
  await expect(basket.total).toHaveText("2 items");
  await expect(basket.lines).toHaveCount(2);

  await basket.clear();
  await expect(basket.total).toHaveText("0 items");
});

test("the search narrows the list", async ({ app, shop }) => {
  await app.open();
  await shop.searchFor("oat");
  await expect.poll(async () => (await shop.products()).length).toBe(1);
});
