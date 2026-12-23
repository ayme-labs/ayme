import type { Page } from "@playwright/test";

export const noLayer = async (page: Page) =>
  (await page.getByRole("dialog").or(page.getByRole("menu")).count()) === 0 ||
  "A dialog or menu is open over the page";
