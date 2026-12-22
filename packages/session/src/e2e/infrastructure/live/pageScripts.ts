// What the tab's page runs for ayme besides the runtime's own in-page
// module, as the source of functions: this package has no types of the DOM,
// since the rest of it runs in Node alone.

/** The one element the ref names, through the runtime's in-page module, as
 * the selector engine ayme registers with Playwright finds it. */
const named = `const [element] = globalThis[Symbol.for("ayme.inPage")]?.queryRef(ref, document) ?? [];
  if (!element) throw new Error("Nothing on the page is " + ref + ".");`;

export const TITLE = `() => document.title`;
export const READY_STATE = `() => document.readyState`;

/** Where e2e's engine keeps the elements it located, by their key. */
export const ELEMENTS = `(keys) => {
  const found = globalThis[Symbol.for("e2e.dom.refs")];
  return keys.map((key) => found?.get(key)?.deref()).filter(Boolean);
}`;

export const SCROLL_TO_REF = `(ref) => {
  ${named}
  element.scrollIntoViewIfNeeded(true);
}`;

/** The Inspector's highlight, which a Playwright project gets from
 * Playwright's `locator.highlight` and e2e has none of: a box that follows
 * the element until it is removed. It has the name of Playwright's own
 * overlay, whose changes the runtime counts as no activity of the page. */
export const SHOW_BOX = `(ref, id, style) => {
  ${named}
  const box = document.createElement("x-pw-glass");
  box.id = id;
  box.setAttribute("data-ayme-exclude", "");
  const always = { position: "fixed", "pointer-events": "none", "z-index": 2147483647 };
  for (const [name, value] of Object.entries({ ...always, ...style }))
    box.style.setProperty(name, String(value));
  document.documentElement.append(box);
  let last;
  const follow = () => {
    if (!box.isConnected) return;
    const { x, y, width, height } = element.getBoundingClientRect();
    const now = [x, y, width, height].join();
    if (now !== last) {
      last = now;
      Object.assign(box.style, {
        left: x + "px", top: y + "px", width: width + "px", height: height + "px",
      });
    }
    requestAnimationFrame(follow);
  };
  follow();
}`;

export const REMOVE_BOX = `(id) => document.getElementById(id)?.remove()`;
