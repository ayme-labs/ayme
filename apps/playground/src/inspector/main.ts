// The script of the Inspector's frame. It loads the Inspector's external
// build, the one a Session serves to its window, unchanged. That build opens
// a WebSocket to the Session's process; the playground has no process, so
// the frame's `WebSocket` is a pipe to the Host in the parent window.
import {
  WIRE_KEY,
  type InspectorWireHost,
  type WindowWire,
} from "../host/inspectorWire";

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 3;

class PipeSocket {
  static readonly OPEN = OPEN;
  readyState = CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  private wire: WindowWire | undefined;

  constructor() {
    // The connection ends with the frame's document, as a socket's does.
    addEventListener("pagehide", () => this.close(), { once: true });
    // After the constructor returns, as a socket opens: the handlers are
    // set by then.
    queueMicrotask(() => {
      const host = (window.parent as unknown as Record<string, unknown>)[
        WIRE_KEY
      ] as InspectorWireHost | undefined;
      if (!host) return this.ended();
      this.wire = host.connect(window, {
        open: () => {
          this.readyState = OPEN;
          this.onopen?.();
        },
        // Each frame after the one before, as a socket's messages arrive.
        message: (frame) =>
          queueMicrotask(() => this.onmessage?.({ data: frame })),
        close: () => this.ended(),
      });
    });
  }

  send(frame: string) {
    this.wire?.receive(frame);
  }

  close() {
    this.wire?.close();
    this.ended();
  }

  private ended() {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    this.onclose?.();
  }
}

(window as unknown as { WebSocket: unknown }).WebSocket = PipeSocket;

// Starts itself on import, in the window it is loaded in, so it is
// imported once the pipe is in place.
void import("@ayme-dev/inspector/external");
