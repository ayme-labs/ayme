/** Package-internal: the parent, through slots and shadow roots. */
export function parentElement(current: Element): Element | null {
  return (
    current.assignedSlot ??
    current.parentElement ??
    (current.getRootNode() as ShadowRoot).host ??
    null
  );
}

/** Package-internal: whether `ancestor` holds `candidate`, through slots and shadow roots. */
export function containsThroughShadow(
  ancestor: Element,
  candidate: Element
): boolean {
  for (let node: Element | null = candidate; node; node = parentElement(node))
    if (node === ancestor) return true;
  return false;
}

/** Package-internal: `element` and its ancestors, nearest first, through slots and shadow roots. */
export function ancestry(element: Element): Element[] {
  const elements: Element[] = [];
  for (let node: Element | null = element; node; node = parentElement(node))
    elements.push(node);
  return elements;
}

/**
 * Package-internal: the elements inside `element`, those in open shadow roots
 * and those a slot shows included, as Playwright's snapshot of it reads them.
 */
export function elementsIn(element: Element): Element[] {
  const found = new Set<Element>();
  // Walking a Set reaches what is added to it meanwhile.
  const roots = new Set<Element | ShadowRoot>([element]);
  const open = (one: Element) => {
    if (one.shadowRoot) roots.add(one.shadowRoot);
    if (!(one instanceof HTMLSlotElement)) return;
    for (const shown of one.assignedElements())
      if (!found.has(shown)) {
        found.add(shown);
        roots.add(shown);
      }
  };
  for (const root of roots) {
    if (root instanceof Element) open(root);
    // Not `children`, which a form field of that name stands in for.
    for (const one of root.querySelectorAll("*")) {
      found.add(one);
      open(one);
    }
  }
  return [...found];
}
