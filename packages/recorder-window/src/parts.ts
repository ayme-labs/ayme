// SPIKE (one window), do not merge: the Recorder window's parts, for the
// Inspector's window to show a recording in. Source, not a build: the
// Inspector bundles what it uses.
export {
  openRecorderChannel,
  useRecorder,
  type RecorderChannel,
} from "./channel";
export { controlsOf, PRIMARY_ICONS, type Controls } from "./controls";
export {
  Banner,
  EntryCard,
  entryCardOf,
  EntryFrame,
  entryShows,
  GapRow,
  INPUTS_NOT_RECORDED,
  reviewOf,
  timelineOf,
  TimelineView,
} from "./timeline";
