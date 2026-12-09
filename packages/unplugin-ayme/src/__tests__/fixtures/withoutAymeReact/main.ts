import { createElement, type ReactElement } from "react";
import { AymeProvider, useAyme, usePageObject } from "@ayme-dev/react";

// An app that uses a framework integration as the quickstarts do: the
// provider at the root, and a component that reads the status and takes a
// Page Object.
class ListPage {}

function List(): ReactElement {
  const { webMCP } = useAyme();
  usePageObject(ListPage);
  return createElement("output", null, webMCP.publicationStatus.state);
}

export function App(): ReactElement {
  return createElement(
    AymeProvider,
    { webMCP: { enabled: false } },
    createElement(List)
  );
}
