import { writeFileSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Effect, Stream } from "effect";
import { expect, it, onTestFinished, vi } from "vitest";

import { sourceWatch } from "./sourceWatch";

/** A folder of the test's own with `files` in it. */
async function folder(files: Record<string, string>) {
  const made = await realpath(await mkdtemp(join(tmpdir(), "ayme-watch-")));
  onTestFinished(() => rm(made, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files))
    await writeFile(join(made, name), text);
  return made;
}

/** A watch on `files`, as a build that read them leaves it. */
function watching(files: readonly string[], failed = false) {
  const watch = sourceWatch();
  onTestFinished(watch.close);
  watch.began();
  for (const file of files) watch.reads(file);
  watch.finished(failed);
  return watch;
}

/** The first edit `watch` tells of, once it does. */
const firstEdit = (watch: ReturnType<typeof sourceWatch>) =>
  Effect.runPromise(Stream.runHead(watch.edits));

/** Whether `watch` tells of an edit within `ms`. */
const toldWithin = (watch: ReturnType<typeof sourceWatch>, ms: number) =>
  Effect.runPromise(
    Stream.runHead(watch.edits).pipe(
      Effect.timeoutOption(ms),
      Effect.map((told) => told._tag === "Some")
    )
  );

/** Waits `ms`, or until `signal` aborts, when the next `throwIfAborted`
 * ends the test's loop. */
const nap = (ms: number, signal: AbortSignal) =>
  sleep(ms, undefined, { signal }).catch(() => undefined);

/** Writes with `write` until `heard` resolves, again each half second it has
 * not: a watch that was only just made may not hear a write at once on every
 * platform, and it gives no sign when it does. Each write is a different one,
 * by its attempt's number. Stops with the test: `signal` is the test's, which
 * aborts when it times out, so no write lands in the next test's time. */
async function writeUntil(
  heard: Promise<unknown>,
  write: (attempt: number) => Promise<void>,
  signal: AbortSignal
) {
  let done = false;
  heard.then(
    () => (done = true),
    () => undefined
  );
  for (let attempt = 0; !done; attempt += 1) {
    signal.throwIfAborted();
    await write(attempt);
    await Promise.race([heard, nap(500, signal)]);
  }
}

/** Runs `write` until the watch heard a change and set its quiet timer
 * again, for a test on a fake clock, which must not move the clock before:
 * the timer starts when the watch hears a change, not when it is made, and
 * how late that is differs by platform. Polls with the real timer, which
 * the fake clock leaves alone. */
function heardAfter(
  armed: { readonly mock: { readonly calls: unknown[] } },
  write: (attempt: number) => Promise<void>,
  signal: AbortSignal
) {
  const before = armed.mock.calls.length;
  const heard = (async () => {
    while (armed.mock.calls.length === before) {
      signal.throwIfAborted();
      await nap(5, signal);
    }
  })();
  return writeUntil(heard, write, signal);
}

/** Moves the quiet timers of the test's watches by hand. */
function fakeQuietClock() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
}

/** Waits `ms`. */
const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("tells of an edit to a file the last build read, also one an editor saves by renaming a new file over it", async () => {
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const watch = watching([join(dir, "Basket.ts")]);

  const edited = firstEdit(watch);
  await writeFile(
    join(dir, "Basket.ts.tmp"),
    "export class Basket { a = 1 }\n"
  );
  await rename(join(dir, "Basket.ts.tmp"), join(dir, "Basket.ts"));

  await expect(edited).resolves.toBeDefined();
});

it("tells a listener that comes later of an edit made since the last build began, and of none from before it", async () => {
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const told: string[] = [];
  const watch = sourceWatch({
    checked: (edit) => told.push(`checked: ${edit}`),
  });
  onTestFinished(watch.close);
  watch.began();
  watch.reads(join(dir, "Basket.ts"));
  watch.finished(false);
  const first = firstEdit(watch);
  await writeFile(join(dir, "Basket.ts"), "export class Basket { a = 1 }\n");
  await first;
  await expect(firstEdit(watch)).resolves.toBeDefined();

  watch.began();
  told.length = 0;
  const later = firstEdit(watch).then(() => told.push("told"));
  await writeFile(join(dir, "Basket.ts"), "export class Basket { a = 2 }\n");
  await later;

  expect(told).toEqual(["checked: true", "told"]);
});

it("tells of an edit made after a build read a file and before the watch reached it", async () => {
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const watch = sourceWatch();
  onTestFinished(watch.close);
  watch.began();
  watch.reads(join(dir, "Basket.ts"));
  await writeFile(join(dir, "Basket.ts"), "export class Basket { a = 1 }\n");

  watch.finished(false);

  await expect(firstEdit(watch)).resolves.toBeDefined();
});

it("a failed build keeps what the last one read watched, and the file a failed import names is watched where its folder would be", async () => {
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const watch = watching([join(dir, "Basket.ts")]);
  watch.began();
  watch.reads(join(dir, "cart", "Cart.ts"));
  watch.finished(true);

  const repaired = firstEdit(watch);
  await mkdir(join(dir, "cart"));
  await writeFile(join(dir, "cart", "Cart.ts"), "export class Cart {}\n");
  await expect(repaired).resolves.toBeDefined();

  watch.began();
  watch.reads(join(dir, "cart", "Cart.ts"));
  watch.finished(true);
  const edited = firstEdit(watch);
  await writeFile(join(dir, "Basket.ts"), "export class Basket { a = 1 }\n");
  await expect(edited).resolves.toBeDefined();
});

const QUIET = 200;

/** A watch on `files`, with its checks for edits as they end, each with
 * whether it found one. */
function checkedWatch(files: readonly string[], failed = false) {
  const checks: boolean[] = [];
  const waiting: ((edit: boolean) => void)[] = [];
  const watch = sourceWatch({
    quietMs: QUIET,
    checked: (edit) => {
      checks.push(edit);
      waiting.splice(0).forEach((resolve) => resolve(edit));
    },
  });
  onTestFinished(watch.close);
  watch.began();
  for (const file of files) watch.reads(file);
  watch.finished(failed);
  return {
    watch,
    checks,
    /** Resolves once the next check ends. */
    nextCheck: () =>
      new Promise<void>((resolve) => waiting.push(() => resolve())),
    nextEdit: () =>
      new Promise<void>((resolve) => {
        const wait = (edit: boolean) => (edit ? resolve() : waiting.push(wait));
        waiting.push(wait);
      }),
  };
}

it("a burst of writes, as a save and a formatter's write after it, is one edit, told once the source was quiet", async ({
  signal,
}) => {
  // The quiet window runs on the test's clock, so how long the real writes
  // take on a slow runner cannot split the burst.
  fakeQuietClock();
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const basket = join(dir, "Basket.ts");
  const { checks } = checkedWatch([basket]);
  vi.advanceTimersByTime(QUIET);
  expect(checks).toEqual([false]);
  const armed = vi.spyOn(globalThis, "setTimeout");

  await heardAfter(
    armed,
    (attempt) => writeFile(basket, `export class Basket {a=${attempt + 1}}\n`),
    signal
  );
  vi.advanceTimersByTime(QUIET - 50);
  await heardAfter(
    armed,
    (attempt) =>
      writeFile(basket, `export class Basket { a = ${attempt + 1} }\n`),
    signal
  );
  // The save's own quiet has passed by now; the formatter's write moved it.
  vi.advanceTimersByTime(QUIET - 50);
  expect(checks).toEqual([false]);
  vi.advanceTimersByTime(50);
  expect(checks).toEqual([false, true]);

  vi.advanceTimersByTime(10 * QUIET);
  expect(checks).toEqual([false, true]);
});

it("says at once that the source changed, before it heard of the write, and tells of that edit once the source was quiet, however often it is asked", async () => {
  fakeQuietClock();
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const basket = join(dir, "Basket.ts");
  const { watch, checks } = checkedWatch([basket]);
  vi.advanceTimersByTime(QUIET);
  expect(watch.changed()).toBe(false);
  vi.advanceTimersByTime(QUIET);
  expect(checks).toEqual([false]);

  // No turn of the event loop passes from here on, so the watch hears of no
  // write, as in a folder it cannot watch.
  writeFileSync(basket, "export class Basket { a = 1 }\n");
  expect(watch.changed()).toBe(true);
  vi.advanceTimersByTime(QUIET - 50);
  expect(watch.changed()).toBe(true);
  vi.advanceTimersByTime(50);
  expect(checks).toEqual([false, true]);

  // Told, and then being built, it is not told again.
  expect(watch.changed()).toBe(true);
  vi.advanceTimersByTime(QUIET);
  watch.began();
  watch.reads(basket);
  expect(watch.changed()).toBe(true);
  vi.advanceTimersByTime(QUIET);
  expect(checks).toEqual([false, true]);
});

it("takes a file dated ahead of the clock for one the build read, and still says when it is edited", async () => {
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const basket = join(dir, "Basket.ts");
  const ahead = new Date(Date.now() + 3_600_000);
  await utimes(basket, ahead, ahead);

  const watch = watching([basket]);
  expect(watch.changed()).toBe(false);

  await writeFile(basket, "export class Basket { a = 1 }\n");
  await utimes(basket, ahead, ahead);
  expect(watch.changed()).toBe(true);
});

it("no longer says the source changed once an edit is built or taken back", async () => {
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const basket = join(dir, "Basket.ts");
  const watch = watching([basket, join(dir, "Cart.ts")]);
  writeFileSync(join(dir, "Cart.ts"), "export class Cart {}\n");
  expect(watch.changed()).toBe(true);
  await rm(join(dir, "Cart.ts"));
  expect(watch.changed()).toBe(false);

  writeFileSync(basket, "export class Basket { a = 1 }\n");
  await after(5);
  watch.began();
  watch.reads(basket);
  watch.finished(false);
  expect(watch.changed()).toBe(false);
});

it("a write that leaves every input as the build read it is no edit, also after a failed build", async ({
  signal,
}) => {
  fakeQuietClock();
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const { watch, checks } = checkedWatch([join(dir, "Basket.ts")], true);
  vi.advanceTimersByTime(QUIET);
  const armed = vi.spyOn(globalThis, "setTimeout");

  await heardAfter(
    armed,
    () => writeFile(join(dir, "Basket.ts"), "export class Basket {}\n"),
    signal
  );
  await heardAfter(
    armed,
    () => writeFile(join(dir, "Basket.js"), "// built beside its source\n"),
    signal
  );
  vi.advanceTimersByTime(QUIET);

  expect(checks).toEqual([false, false]);
  vi.useRealTimers();
  expect(await toldWithin(watch, 50)).toBe(false);
});

it("a build that succeeded watches only what it read: a file only an earlier build read is no input any more", async () => {
  const dir = await folder({
    "Basket.ts": "export class Basket {}\n",
    "Cart.ts": "export class Cart {}\n",
  });
  const { watch, checks, nextCheck } = checkedWatch([
    join(dir, "Basket.ts"),
    join(dir, "Cart.ts"),
  ]);
  await nextCheck();
  watch.began();
  watch.reads(join(dir, "Basket.ts"));
  watch.finished(false);
  await nextCheck();
  const checked = nextCheck();

  await writeFile(join(dir, "Cart.ts"), "export class Cart { a = 1 }\n");
  await checked;

  expect(checks).toEqual([false, false, false]);
});

it("a file written after its build began is an edit, also when the build read it after the write, since the build may have read it before", async () => {
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const watch = sourceWatch();
  onTestFinished(watch.close);
  watch.began();
  await after(5);
  await writeFile(join(dir, "Basket.ts"), "export class Basket { a = 1 }\n");
  watch.reads(join(dir, "Basket.ts"));

  watch.finished(false);

  expect(await toldWithin(watch, 2000)).toBe(true);
});

it("a file whose folder does not exist either is watched from the nearest folder that does, told once it appears, and again at its next write before a build", async ({
  signal,
}) => {
  const root = await folder({});
  const dir = join(root, "watched");
  await mkdir(dir);
  // Written outside the watched folder, so the watch hears only the rename.
  await mkdir(join(root, "staged", "cart"), { recursive: true });
  await writeFile(
    join(root, "staged", "cart", "Cart.ts"),
    "export class Cart {}\n"
  );
  const cart = join(dir, "pom", "cart", "Cart.ts");
  const { watch, nextCheck, nextEdit } = checkedWatch([cart], true);
  expect(watch.lost()).toBeUndefined();
  await nextCheck();

  const appeared = nextEdit();
  await mkdir(join(dir, "pom"));
  await rename(join(root, "staged", "cart"), join(dir, "pom", "cart"));
  await appeared;

  const written = nextEdit();
  await writeUntil(
    written,
    (attempt) => writeFile(cart, `export class Cart { a = ${attempt} }\n`),
    signal
  );
});

it("a closed watch checks nothing more: neither the check it had coming nor a write after it, after several builds", async () => {
  const dir = await folder({ "Basket.ts": "export class Basket {}\n" });
  const { watch, checks, nextCheck } = checkedWatch([join(dir, "Basket.ts")]);
  await nextCheck();
  watch.began();
  watch.reads(join(dir, "Basket.ts"));
  watch.finished(false);

  watch.close();
  await writeFile(join(dir, "Basket.ts"), "export class Basket { a = 1 }\n");
  await after(400);

  expect(checks).toEqual([false]);
});

it("a folder put in place of a watched one, as on a branch switch, is watched from the next build on", async ({
  signal,
}) => {
  const dir = await folder({});
  await mkdir(join(dir, "pom"));
  const basket = join(dir, "pom", "Basket.ts");
  await writeFile(basket, "export class Basket {}\n");
  const { watch, nextCheck, nextEdit } = checkedWatch([basket]);
  await nextCheck();

  const switched = nextEdit();
  await rename(join(dir, "pom"), join(dir, "pom-before"));
  await mkdir(join(dir, "pom"));
  await writeUntil(
    switched,
    (attempt) =>
      writeFile(basket, `export class Basket { a = ${attempt + 1} }\n`),
    signal
  );
  watch.began();
  watch.reads(basket);
  watch.finished(false);
  await nextCheck();

  const edited = nextEdit();
  await writeUntil(
    edited,
    (attempt) => writeFile(basket, `export class Basket { b = ${attempt} }\n`),
    signal
  );
});

// Root reads every folder, so only another user is refused one.
it.skipIf(process.getuid?.() === 0)(
  "a folder that cannot be watched is told, with why, until a build finds it can be",
  async () => {
    const dir = await folder({});
    const locked = join(dir, "pom");
    await mkdir(locked);
    await writeFile(join(locked, "Basket.ts"), "export class Basket {}\n");
    await chmod(locked, 0o000);
    onTestFinished(() => chmod(locked, 0o755));

    const watch = watching([join(locked, "Basket.ts")]);
    expect(watch.lost()).toBe(
      `${locked}: EACCES: permission denied, watch '${locked}'`
    );

    await chmod(locked, 0o755);
    watch.began();
    watch.reads(join(locked, "Basket.ts"));
    watch.finished(false);
    expect(watch.lost()).toBeUndefined();
  }
);
