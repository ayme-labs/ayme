---
status: deprecated
supersedes: ADR-0038
---

# ayme resolves a Structural Ref through its own selector engine

A Structural Ref names an element that ayme's In-page Module named: in a capture, in a probe of a Page Object Root, or when the runtime asked for an element's ref, synthetic refs included. ayme reaches that element on the page for two things: the Inspector's highlights, of a Page Object member or of the element an Interaction acted on, and the scroll that settles a Page Object Root's click point before a call tests reach (ADR-0062).

We decided that ayme registers its own selector engine, `ayme-ref`, through Playwright's public selector registration, on the Playwright each Node Host runs on: the project's Playwright in a Session, and Playwright Lite in the hosted playground. The engine resolves a ref through the document's In-page Module (ADR-0049), which keeps the element each of its refs names, and core's Structural Ref grammar writes and reads the selector in the one place that owns it. Real and synthetic refs resolve the same way. The engine takes a ref and returns elements: that is all Playwright sees of ayme. In the browser, Playwright Lite calls the engine as a function in the page's one JavaScript world, so a Content Security Policy that forbids evaluation leaves it working, and the engine registers on any page ayme runs on.

## Considered and rejected

- Playwright's own `aria-ref` selector. Playwright resolves only the refs it minted in its own latest snapshot, so a synthetic ref, or the ref of an element that snapshot gave none, finds nothing, and Playwright becomes a second owner of the lookup.
- Real refs for Page Object Roots through a Playwright Lite fork option that keeps the elements ayme names. Every change needs a fork tag and a repin, and the lookup stays tied to what Playwright's snapshot mints.

## Cost

A locator that carries a Structural Ref resolves only where ayme's runtime is loaded, which is the only place such a locator is valid.
