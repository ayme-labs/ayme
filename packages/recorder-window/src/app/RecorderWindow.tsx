import { TooltipProvider } from "@ayme-dev/design-system/components/tooltip";
import { useEffect, useRef } from "react";

import { useRecorder, type WindowChannel } from "../channel";
import { ControlsView, useTheme } from "../controls";
import {
  TimelineView,
  timelineOf,
  useArriving,
  useFollowEnd,
  windowTitle,
} from "../timeline";

/** The recorder window: the controls above, the recording below, both the
 * newest state the channel has told. It is dark as the person chose or as
 * the system is, followed live, and has the toolbar on the page follow it,
 * and its title names the page that is open.
 * While the person is at the end of the recording, it follows each new step. */
export function RecorderWindow({ channel }: { channel: WindowChannel }) {
  const { state, send, ask } = useRecorder(channel);
  const { visits, commands, setup } = timelineOf(state);
  const { preference, choose, dark } = useTheme();
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  // As the window opens too: one that reloads keeps its choice only where
  // its browser lets it store one.
  useEffect(() => channel.showTheme(preference), [channel, preference]);
  const arriving = useArriving(state);
  const title = windowTitle(state?.url ?? null);
  useEffect(() => {
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
  const content = useRef<HTMLDivElement>(null);
  useFollowEnd(content);
  return (
    <TooltipProvider>
      <div
        ref={content}
        className="flex min-h-dvh flex-col text-sm antialiased"
      >
        <ControlsView
          state={state}
          onCommand={send}
          theme={{ preference, onChange: choose }}
        />
        <TimelineView
          visits={visits}
          commands={commands}
          setup={setup}
          arriving={arriving}
          onCommand={ask}
        />
      </div>
    </TooltipProvider>
  );
}
