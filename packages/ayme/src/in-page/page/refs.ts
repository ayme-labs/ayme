// Stryker disable all
// The document's one ref world: the Structural Ref ayme gives an element, the
// same for as long as the element lives. Runs in the document, with nothing
// outside this file.

/** One document's refs, `s_<n>`, minted the first time an element is named. */
export function createRefWorld() {
  const refs = new WeakMap<Element, string>();
  const byRef = new Map<string, WeakRef<Element>>();
  let last = 0;
  return {
    nameOf(element: Element): string {
      let ref = refs.get(element);
      if (ref === undefined) {
        // The refs of elements the page let go of go with them.
        for (const [old, held] of byRef)
          if (held.deref() === undefined) byRef.delete(old);
        ref = `s_${++last}`;
        refs.set(element, ref);
        byRef.set(ref, new WeakRef(element));
      }
      return ref;
    },
    /** The element `ref` names, while it is in this document. */
    elementOf(ref: string): Element | undefined {
      const element = byRef.get(ref)?.deref();
      return element?.isConnected && element.ownerDocument === document
        ? element
        : undefined;
    },
    queryRef(ref: string, root?: Node): Element[] {
      const element = byRef.get(ref)?.deref();
      return element?.isConnected && (!root || holds(root, element))
        ? [element]
        : [];
    },
  };
}

/** `element` and its ancestors, across slots and shadow roots. */
export function ancestry(element: Element): Element[] {
  const elements: Element[] = [];
  for (let ancestor: Element | null = element; ancestor;) {
    elements.push(ancestor);
    ancestor =
      ancestor.assignedSlot ??
      ancestor.parentElement ??
      ((ancestor.getRootNode() as ShadowRoot).host as Element | undefined) ??
      null;
  }
  return elements;
}

/** `root` holds `element` when it is an ancestor across shadow roots. */
function holds(root: Node, element: Element): boolean {
  for (let node: Node | null = element; node;)
    if (node === root) return true;
    else node = node instanceof ShadowRoot ? node.host : node.parentNode;
  return false;
}
