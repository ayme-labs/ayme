import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { open, type Entry, type ZipFile } from "yauzl";

import type { SnapshotId, TraceCallId } from "../../timeline/domain";

// Where a trace holds each snapshot, read from the trace's own events. A
// snapshot's marker is a group named for the snapshot's id, with the mark's
// call inside it, and the stock trace tool opens a snapshot by that call's id.

/** A trace event as far as a marker goes: the start of an action. */
type ActionStart = {
  readonly type?: unknown;
  readonly callId?: unknown;
  readonly parentId?: unknown;
  readonly method?: unknown;
  readonly title?: unknown;
  readonly params?: { readonly expression?: unknown };
};

/** The event a line of a trace holds, or none for a line that holds none. */
function eventOf(line: string): ActionStart | undefined {
  try {
    return JSON.parse(line) as ActionStart;
  } catch {
    return undefined;
  }
}

/**
 * The mark's call inside each snapshot's marker, by the id Playwright gave
 * it. `events` are a trace's events, one JSON text a line, and `mark` is the
 * function the adapter evaluates as a mark, as text: Playwright puts every
 * call of the context into an open group, so another call can land in a
 * marker before the mark's own, and its id would open another moment or
 * another page. Lists a snapshot only when its marker has the mark's call.
 */
export async function callIdsOfSnapshots(
  events: Iterable<string> | AsyncIterable<string>,
  snapshots: ReadonlySet<SnapshotId>,
  mark: string
): Promise<Readonly<Record<SnapshotId, TraceCallId>>> {
  const markers = new Map<string, SnapshotId>();
  const callIds: Record<SnapshotId, TraceCallId> = {};
  for await (const line of events) {
    // Only a group or a call inside one matters, and a trace is mostly page
    // snapshots: those lines are passed over unread.
    if (!line.includes("tracingGroup") && !line.includes("parentId")) continue;
    const event = eventOf(line);
    if (event?.type !== "before" || typeof event.callId !== "string") continue;
    if (event.method === "tracingGroup") {
      const id = event.title as SnapshotId;
      if (snapshots.has(id)) markers.set(event.callId, id);
      continue;
    }
    const snapshot =
      typeof event.parentId === "string"
        ? markers.get(event.parentId)
        : undefined;
    if (snapshot && event.params?.expression === mark)
      callIds[snapshot] ??= event.callId as TraceCallId;
  }
  return callIds;
}

/**
 * The mark's call inside each snapshot's marker, read from the trace file
 * itself. Only the trace's events are read, not the pages and responses the
 * file holds beside them. A file that cannot be read as a trace gives none:
 * the trace is still there to be opened, only the package cannot say where
 * to look.
 */
export async function snapshotCallIds(
  traceFile: string,
  snapshots: ReadonlySet<SnapshotId>,
  mark: string
): Promise<Readonly<Record<SnapshotId, TraceCallId>>> {
  try {
    return await callIdsOfSnapshots(eventsOf(traceFile), snapshots, mark);
  } catch {
    return {};
  }
}

/** The events of a trace file, a line each: its entries named `*.trace`. */
async function* eventsOf(traceFile: string): AsyncGenerator<string> {
  const zip = await new Promise<ZipFile>((resolve, reject) => {
    open(traceFile, { lazyEntries: true, autoClose: false }, (error, opened) =>
      error ? reject(error) : resolve(opened)
    );
  });
  try {
    for (const entry of await entriesOf(zip)) {
      if (!entry.fileName.endsWith(".trace")) continue;
      const events = await new Promise<Readable>((resolve, reject) => {
        zip.openReadStream(entry, (error, stream) =>
          error ? reject(error) : resolve(stream)
        );
      });
      try {
        yield* createInterface({ input: events, crlfDelay: Infinity });
      } finally {
        // The zip keeps its file open until each stream it gave is done,
        // and one whose reader left early never is.
        events.destroy();
      }
    }
  } finally {
    zip.close();
  }
}

/** Every entry a zip lists, without what is in them. */
function entriesOf(zip: ZipFile): Promise<readonly Entry[]> {
  return new Promise((resolve, reject) => {
    const entries: Entry[] = [];
    zip.on("entry", (entry: Entry) => {
      entries.push(entry);
      zip.readEntry();
    });
    zip.once("end", () => resolve(entries));
    zip.once("error", reject);
    zip.readEntry();
  });
}
