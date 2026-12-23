export { AriaRefSchema } from "./tree/StructuralTypes";
export type { AriaRef } from "./tree/StructuralTypes";
export {
  isSyntheticRef,
  selectorForRef,
  SYNTHETIC_ROOT_REF,
  syntheticRef,
} from "./tree/StructuralRef";
export { StructuralNode } from "./tree/StructuralNode";
export { StructuralTree } from "./tree/StructuralTree";
export {
  selfChangesOf,
  type StructuralPropertyChange,
} from "./tree/StructuralSelfChange";
export { SyntheticAriaRefFactory } from "./tree/SyntheticAriaRefFactory";
export { projectStructuralNodeForest } from "./projection/StructuralProjection";
export { renderCompactStructuralNodeForest } from "./projection/CompactStructuralTreeRenderer";
export {
  StructuralNodeForest,
  structuralNodeForest,
} from "./projection/StructuralNodeForest";
export { PageIdSchema } from "./capture/PageId";
export type { PageId } from "./capture/PageId";
export { MonotonicTimeMsSchema } from "./capture/MonotonicTimeMs";
export type { MonotonicTimeMs } from "./capture/MonotonicTimeMs";
export { StructuralObservationSession } from "./observation/StructuralObservationSession";
export { startsNewVisit } from "./observation/StructuralTimeline";
export type { StructuralObservationEntry } from "./observation/StructuralTimeline";
export type { PageActivitySource } from "./observation/PageActivitySource";
export type { MonotonicClock } from "./observation/MonotonicClock";
export {
  waitForSettled,
  SETTLED_PAGE_QUIET_MS,
  SETTLED_PAGE_DEADLINE_MS,
} from "./observation/waitForSettled";
