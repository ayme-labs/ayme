# Trace fixtures

Expected call ids come from here, never from the code under test.

Each file is from a trace real Playwright wrote of one page with the Recorder's
marker pattern: a group named `snapshot_1` with one `page.evaluate` inside, a
plain `page.evaluate`, a group named `snapshot_2` with one `page.evaluate`
inside, and a group named `not a snapshot` with one inside.

- `markers-1.62.trace`: the events (`trace.trace`) of that trace on Playwright
  1.62.0, where a call's id is `call@<n>`.
- `markers-1.66.trace`: the same on Playwright 1.66.0, where an id starts with
  four letters of the trace's own.
- `markers-1.66.zip`: the whole trace file `markers-1.66.trace` is from.

The script ran as `node -e`, so the traces name no file of the machine that
made them.
