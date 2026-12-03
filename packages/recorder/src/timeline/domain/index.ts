export type {
  ClickDocumentId,
  ElementLookup,
  InteractionReport,
  PressedElement,
  PageId,
  PageSnapshot,
  RecordedInteraction,
  RecordingTrace,
  SnapshotId,
  TimelineAddition,
  TracePosition,
  VisitCause,
} from "./recorded";
export { labelOf } from "./elementNames";
export {
  pictureRef,
  snapshotRef,
  type FirstRef,
  type PictureRef,
  type SnapshotRef,
} from "./refs";
export { sameDocument, Timeline, type PackageHeader } from "./timeline";
