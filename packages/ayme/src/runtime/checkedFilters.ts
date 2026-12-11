import type { Page } from "@playwright/test";
import { registerFilterThrough } from "../in-page";
import type { FilterCheck } from "../in-page";
import type { ElementFilter, SessionFilter } from "../shared";

/**
 * The options' `ignore` for a session on `page`, as a Node host registers
 * it: a selector checked through the slot's check, a function called once
 * with `page`. Rejects with a `ToolInputError` for a selector the page
 * cannot parse, and for a function that throws or returns no Locator.
 */
export async function checkedIgnore(
  check: (filter: { selector: string }) => Promise<FilterCheck>,
  page: Page,
  ignore: ElementFilter | undefined
): Promise<SessionFilter | undefined> {
  return ignore === undefined
    ? undefined
    : registerFilterThrough(check, "`ignore`", ignore, page);
}
