import type { BrowserProvider } from "@e2e-dev/web";

/** The browser of the project's Session, so that `ayme` and the Inspector
 * window follow the page a test drives. AYME_BROWSER is the address that
 * `ayme open` prints, because no command tells it afterwards. */
export function aymeSession(): BrowserProvider {
  return {
    name: "ayme",
    // e2e gives a test a browser context of its own otherwise, whose tabs a
    // Session on e2e's engine cannot take.
    scope: "attempt",
    async acquire({ env }) {
      const address = env["AYME_BROWSER"];
      if (!address)
        throw new Error(
          "Set AYME_BROWSER to the address that ayme open prints."
        );
      return { id: address, cdpEndpoint: address, reconnectEndpoint: address };
    },
    release: async () => {},
  };
}
