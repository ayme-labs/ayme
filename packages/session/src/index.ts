// The front door, for the CLI: promises and plain data only, so the CLI
// needs neither Effect's nor Playwright's types.
export {
  agentAppPage,
  askCall,
  askSession,
  listSessions,
  openSession,
  recordingsOf,
  recordingStatus,
  runSessionProcess,
  startRecording,
} from "./process/infrastructure";
export type { AgentAppPage, RecordingAnswer } from "./process/infrastructure";
export type { SessionAnswer, SessionRequest } from "./session/domain";
export type { SessionRecorder } from "./session/application";
