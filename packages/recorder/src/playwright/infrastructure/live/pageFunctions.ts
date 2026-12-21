import {
  drawHighlight,
  followPicking,
  outline,
  startPicking,
  type HighlightBox,
  type PickingStart,
} from "../in-page/drawing";
import { awaitItsClient, pickWithGate } from "../in-page/calls";
import { gateIn } from "../in-page/gate";
import {
  actedOn,
  ancestorRefsIn,
  ariaRefOf,
  elementAbove,
  pathFacts,
  targetWatchIn,
} from "../in-page/watches";
import {
  actedOnIndex,
  ancestorChain,
  clickHeld,
  clickOnPressed,
  clickUntouched,
  controlsSelector,
  elementName,
  gateStartsOn,
  impliedRole,
  innermost,
  keyHeld,
  keyRoute,
  keyTarget,
  labelOf,
  leftAlone,
  modifiersOf,
  mouseRoute,
  namedByContent,
  notExposedThere,
  ownNameOf,
  pressedElements,
  reachesPlaywright,
  recordersOwn,
  sameJson,
  strayClickUntouched,
  recordedAsPress,
  replayed,
  replayedEffect,
  roleOf,
  arrivingEvent,
  heldButton,
  typingKey,
  withRules,
} from "../pageRules";

// The page functions that decide by rules, joined with those rules as the
// adapter sends them into a page: here, where the page code and the plain
// rules meet, since neither may reach the other's folder.

export const installGate: (held: string) => void = withRules(
  gateIn,
  {
    recordedAsPress,
    keyTarget,
    clickHeld,
    clickUntouched,
    clickOnPressed,
    strayClickUntouched,
    controlsSelector,
    pathFacts,
    innermost,
    modifiersOf,
    pressedElements,
    elementAbove,
    replayed,
    replayedEffect,
    arrivingEvent,
    heldButton,
    gateStartsOn,
    mouseRoute,
    keyRoute,
    keyHeld,
    reachesPlaywright,
  },
  [
    leftAlone,
    typingKey,
    sameJson,
    elementName,
    roleOf,
    labelOf,
    ownNameOf,
    impliedRole,
    namedByContent,
    actedOnIndex,
  ]
);

export const awaitItsClientIn: (controller: string) => void = withRules(
  awaitItsClient,
  { notExposedThere }
);

const ancestorRules = { ancestorChain, elementAbove, ariaRefOf };

export const installTargetWatch: (tell: string) => void = withRules(
  targetWatchIn,
  { ...ancestorRules, actedOnIndex, controlsSelector, pathFacts, actedOn }
);

export const ancestorRefs: (element: Element) => (string | null)[] = withRules(
  ancestorRefsIn,
  ancestorRules
);

/** Draws the recorder's highlight in a page: `drawHighlight` with the
 * outline it shares with picking. */
export const highlightIn: (boxes: readonly HighlightBox[] | null) => void =
  withRules(drawHighlight, { outline });

/** Outlines the element under the mouse in a document while Playwright
 * picks, or no longer. */
export const followPickingIn: (on: boolean) => void = withRules(followPicking, {
  outline,
  recordersOwn,
});

/** Starts a document that loads while Playwright picks with the outline
 * following the mouse and its gate leaving the picking click to Playwright,
 * or with neither, as the latest start said. */
export const startPickingIn: (start: PickingStart) => void = withRules(
  startPicking,
  { outline, recordersOwn, followPicking, pickWithGate }
);
