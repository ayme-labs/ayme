// Run with Playwright CLI's `run-code --filename` on the dogfooding Session's
// Tab, another Session's Inspector window: the window mounts its panel in a
// closed shadow root, which neither the Session's Page Objects nor its page
// state read. From the next load on, the panel's root is open while this
// automation stays attached, and the Tab loads again.
// Playwright CLI's run-code wraps the file in parentheses, so its one function
// expression ends without the semicolon Prettier would add.
// prettier-ignore
async (page) => {
  await page.context().addInitScript(() => {
    const attachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      return attachShadow.call(
        this,
        this.localName === "ayme-inspector" ? { ...init, mode: "open" } : init
      );
    };
  });
  await page.reload();
}
