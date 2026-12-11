import {
  elementsOf,
  isInteraction,
  kindOf,
  valueOf,
  type CallSubject,
} from "./playwrightCalls";

export type { CallSubject } from "./playwrightCalls";

/**
 * One input a Run gave the page through the runtime's Page: an input on an
 * element, such as a click, fill, key press, hover, selection or drag, or a
 * keyboard or mouse input, `mouse.wheel` included. Waits, assertions, focus
 * changes, navigations and `scrollIntoViewIfNeeded` are not Interactions.
 */
export type Interaction = Readonly<{
  /** The method, e.g. "click", or "keyboard.press" for the keyboard's. */
  operation: string;
  /** The locator it acted on; absent for the keyboard and the mouse. */
  locator?: string;
  /**
   * The Page Object member whose locator it acted on, by its path from the
   * registered Page Object as the member was read for the call, e.g.
   * "ListPage.items[1].nameButton"; absent for a locator no member handed out.
   */
  member?: string;
  /**
   * For a member read from a collection, such as `items[1]`, the key of the
   * one element its locator matched as the call started: the element it
   * acted on, whichever place that element has since. A key names its
   * element in one document only, so it names none once the page navigates.
   */
  elementKey?: string;
  /** The value it was given, e.g. a fill's text or a pressed key. */
  value?: string;
}>;

/**
 * Package-internal: whether `member` was read from a collection, whose
 * index names its element only as the member was read.
 */
export function isCollectionElement(member: string): boolean {
  return /\[\d+\]/.test(member);
}

/**
 * Package-internal: the Interaction a call on the runtime's Page is, or
 * undefined for a call that is not one. The Playwright call table says
 * which calls are, and where their element and value sit.
 */
export function interactionOf(
  subject: CallSubject,
  target: object,
  method: string | symbol,
  args: readonly unknown[]
): Interaction | undefined {
  if (!isInteraction(kindOf(subject, method))) return undefined;
  const [locator] = elementsOf(subject, target, method as string, args);
  const value = valueOf(subject, method as string, args);
  return {
    operation:
      subject === "keyboard" || subject === "mouse"
        ? `${subject}.${method as string}`
        : (method as string),
    ...(locator && { locator: locator.toString() }),
    ...(typeof value === "string" && { value }),
  };
}
