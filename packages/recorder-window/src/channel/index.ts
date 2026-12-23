export type {
  RecorderChannel,
  ToolbarChannel,
  WindowChannel,
} from "./application/recorderChannel";
export { openRecorderChannel } from "./infrastructure/webSocketRecorderChannel";
export { useRecorder } from "./presentation/useRecorder";
export { useWindowTheme } from "./presentation/useWindowTheme";
export { openPageRecorderChannel } from "./infrastructure/pageRecorderChannel";
