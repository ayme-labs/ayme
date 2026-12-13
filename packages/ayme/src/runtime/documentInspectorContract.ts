import { selectorForRef } from "@ayme-dev/core/structural-observation";
import { inPage } from "../in-page";
import { subscribeToRegisteredPoms } from "../page-objects/infrastructure";
import { pageOfDocument } from "../page-state/infrastructure";
import { getPomDefinitionText } from "../tools/infrastructure";
import type { InspectorContract } from "../shared";
import type { Ayme } from "./runtime";
import { createHighlights } from "./inspectorHighlights";
import { createInspectorContract } from "./inspectorContract";
import {
  lookAtInspectorState,
  registeredPageObjects,
  registeredPomDefinitions,
} from "./inspectorLook";

/** What the contract reads of the runtime's sessions. */
export type DocumentRuntime = {
  started(): Ayme | undefined;
  subscribeToStarted(listener: () => void): () => void;
};

/**
 * The Inspector contract of the document's started session, over the
 * runtime's stores: what an Inspector in the page calls directly.
 */
export function createDocumentInspectorContract({
  started,
  subscribeToStarted,
}: DocumentRuntime): InspectorContract {
  return createInspectorContract({
    started,
    subscribeToStarted: (listener) => subscribeToStarted(() => listener()),
    registry: {
      pageObjects: registeredPageObjects,
      pomDefinitions: registeredPomDefinitions,
      subscribe: (listener) => subscribeToRegisteredPoms(listener),
    },
    look: lookAtInspectorState,
    keyedRefs: (keys) => inPage(pageOfDocument(document)).keyedRefs(keys),
    pomDefinitionText: (names) => getPomDefinitionText(...names),
    highlights: createHighlights((ref) =>
      pageOfDocument(document).locator(selectorForRef(ref))
    ),
  });
}
