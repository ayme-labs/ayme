// The script of the Inspector's frame. It loads the Inspector's external
// build, the one a Session serves to its window, unchanged. That build opens
// a WebSocket to the Session's process; here the frame's `WebSocket` is a
// pipe to the Host in the parent window.
import {
  WIRE_KEY,
  type InspectorWireHost,
  type WindowWire,
} from "../host/inspectorWire";

const OPEN = 1;
const CLOSED = 3;

class PipeSocket {
  static readonly OPEN = OPEN;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private wire: WindowWire | undefined;

  constructor(readonly url: string) {
    // After the constructor returns, as a socket opens: the handlers are
    // set by then.
    queueMicrotask(() => {
      const host = (window.parent as unknown as Record<string, unknown>)[
        WIRE_KEY
      ] as InspectorWireHost | undefined;
      if (!host) {
        this.readyState = CLOSED;
        return this.onclose?.();
      }
      this.readyState = OPEN;
      this.onopen?.();
      this.wire = host.connect((frame) =>
        // Each frame after the one before, as a socket's messages arrive.
        queueMicrotask(() => this.onmessage?.({ data: frame }))
      );
    });
  }

  send(frame: string) {
    this.wire?.receive(frame);
  }

  close() {
    this.readyState = CLOSED;
    this.wire?.close();
  }
}

(window as unknown as { WebSocket: unknown }).WebSocket = PipeSocket;

// Starts itself on import, in the window it is loaded in, so it is
// imported once the pipe is in place.
void import("@ayme-dev/inspector/external");
