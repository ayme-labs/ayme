// Stryker disable all
// The document's one ref world: the Structural Ref ayme gives an element, the
// same for as long as the element lives. Runs in the document.
import { createNames } from "./names";

/** One document's refs, `s_<n>`, minted the first time an element is named. */
export function createRefWorld() {
  const { nameOf, elementOf } = createNames("s_");
  return {
    nameOf,
    /** The element `ref` names, while it is in this document. */
    elementOf(ref: string): Element | undefined {
      const element = elementOf(ref);
      return element?.isConnected && element.ownerDocument === document
        ? element
        : undefined;
    },
    queryRef(ref: string, root?: Node): Element[] {
      const element = elementOf(ref);
      return element?.isConnected && (!root || holds(root, element))
        ? [element]
        : [];
    },
  };
}

/** `root` holds `element` when it is an ancestor across shadow roots. */
function holds(root: Node, element: Element): boolean {
  for (let node: Node | null = element; node;)
    if (node === root) return true;
    else node = node instanceof ShadowRoot ? node.host : node.parentNode;
  return false;
}
