// The engine's front door. Promises, callbacks and plain data only: no Effect
// type and no Playwright type is reachable from here (src/publicTypes.check.test.ts).
export type {
  CommandResult,
  InteractionDetails,
  RecordedVisit,
  RecorderCommand,
  RecorderPhase,
  RecorderState,
  RecorderUpdate,
  RecordingOutcome,
  TimelineEntry,
  UnverifiedPlaywright,
} from "./contract";
export { startRecorder, type Recorder, type RecorderOptions } from "./engine";
export { RecorderStartError, type RecorderStartReason } from "./session/domain";
// SPIKE (recorder Page Objects): who reads the project's Page Objects.
export type { PageObjectsRead, PageObjectsReader } from "./timeline/domain";
