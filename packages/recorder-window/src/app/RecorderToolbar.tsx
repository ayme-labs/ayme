import { useRecorder, useWindowTheme, type ToolbarChannel } from "../channel";
import { ToolbarView, useDark } from "../controls";

/** The toolbar in a recorded page: the controls, showing the newest state
 * the channel has told, in the theme the recorder's window is on. */
export function RecorderToolbar({ channel }: { channel: ToolbarChannel }) {
  const { state, send } = useRecorder(channel);
  const dark = useDark(useWindowTheme(channel));
  return (
    <div className={dark ? "dark" : undefined}>
      <ToolbarView state={state} onCommand={send} />
    </div>
  );
}
