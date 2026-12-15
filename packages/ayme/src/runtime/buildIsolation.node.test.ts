// Which build's root declarations a Node Host reads when builds load beside
// each other, against the built package over real Playwright Chromium. Each
// scenario runs in a Node process of its own: Vitest's module runner
// evaluates each module in a turn of its own, where Node evaluates a graph
// without a top-level await in one, as it does a Session's build.
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { expect, it, onTestFinished } from "vitest";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../../dist");
const playwright = pathToFileURL(
  createRequire(import.meta.url).resolve("@playwright/test")
).href;

const CARD = {
  className: "Card",
  file: "src/Card.ts",
  members: [{ memberName: "root", kind: "locator", access: "getter" }],
  tools: [
    {
      methodName: "open",
      toolName: "Card.open",
      description: "",
      parameters: [],
    },
  ],
  components: [],
};
const BOARD = {
  className: "Board",
  file: "src/Board.ts",
  members: [
    {
      memberName: "card",
      kind: "component",
      access: "getter",
      componentClassName: "Card",
      collection: false,
    },
  ],
  tools: [],
  components: [CARD],
};

/**
 * What a scenario has: `modules(files)` writes modules that import the built
 * package, as a Session's bundle does, into a folder beside the script and
 * returns it;
 * `cardClass(rooted)` and `boardClass` are a module's text declaring and
 * registering Card, and Board, which reaches the `Card` in its scope;
 * `imported(dir, file)` imports a module as code that loads no build does;
 * `loaded(dir)` loads a build's `entry.mjs` as the Session's loader does,
 * in one load where the package offers one; `gate(name)` makes a gate a
 * module waits at as `await globalThis.gates[name]` and returns its opener;
 * `settle()` lets waiting modules go on; `host(Board)` starts a Node Host
 * with `Board` on a page that shows Card's root and returns `{ ayme, card }`,
 * where `card()` says whether Card's tool takes an id and whether the
 * listing gives one; `internal` is the built package's internal entry.
 */
const harness = (scenario: string) => `
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const pw = await import(${JSON.stringify(playwright)});
const { chromium, selectors } = pw.default ?? pw;
const internal = await import(${JSON.stringify(pathToFileURL(join(dist, "internal.mjs")).href)});
const IMPORTS = ${JSON.stringify(`import { ayme } from ${JSON.stringify(pathToFileURL(join(dist, "playwright.mjs")).href)};\nimport { registerCompiledPom } from ${JSON.stringify(pathToFileURL(join(dist, "internal.mjs")).href)};\n`)};
const cardClass = (rooted) => \`
export class Card {
  constructor(page) { this.page = page; }
  get root() { return this.page.locator("#card"); }
  async open() {}
}
ayme(\${rooted ? "{ root: (self) => self.root }" : ""})(Card);
registerCompiledPom(Card, ${JSON.stringify(JSON.stringify(CARD)).slice(1, -1)});
\`;
const boardClass = \`
export class Board {
  constructor(page) { this.page = page; }
  get card() { return new Card(this.page); }
}
ayme()(Board);
registerCompiledPom(Board, ${JSON.stringify(JSON.stringify(BOARD)).slice(1, -1)});
\`;
// Beside this script, in the folder the test removes.
const root = join(dirname(fileURLToPath(import.meta.url)), "builds");
let folders = 0;
async function modules(files) {
  const dir = join(root, String(folders++));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), IMPORTS + text);
  }
  return dir;
}
const url = (dir, file) => pathToFileURL(join(dir, file)).href;
const imported = (dir, file) => import(url(dir, file));
const loaded = (dir) =>
  (internal.loadingPageObjects ?? ((load) => load()))(() => imported(dir, "entry.mjs")).then(({ Board }) => Board);
function gate(name) {
  globalThis.gates ??= {};
  let open;
  globalThis.gates[name] = new Promise((done) => (open = done));
  return open;
}
const settle = () => new Promise((done) => setTimeout(done, 20));
const browser = await chromium.launch();
async function host(Board) {
  const page = await browser.newPage();
  await page.setContent('<main><section id="card"><button>Open</button></section></main>');
  const ayme = internal.createNodeHost({ page, pageObjects: [Board] }, selectors);
  await ayme.start();
  const caller = internal.pageObjectCallerOf(ayme, "ayme-command");
  await caller.listing();
  return {
    ayme,
    async card() {
      const { pageObjectTree } = await caller.listing();
      return {
        takesId: internal.pageObjectToolTakesId(ayme, "Card.open"),
        listsId: pageObjectTree.includes("Card po"),
      };
    },
  };
}
try {
  const result = await (async () => {${scenario}})();
  console.log("RESULT " + JSON.stringify(result));
} finally {
  await browser.close();
}
process.exit(0);
`;

/** What `scenario`, the body of an async function, returns, run in a Node
 * process of its own with the harness's names in scope. */
async function run(scenario: string): Promise<unknown> {
  const dir = await mkdtemp(join(tmpdir(), "ayme-scenario-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "scenario.mjs");
  await writeFile(file, harness(scenario));
  const { stdout } = await promisify(execFile)(process.execPath, [file]);
  const line = stdout.split("\n").find((text) => text.startsWith("RESULT "));
  return JSON.parse(line!.slice("RESULT ".length));
}

const rooted = { takesId: true, listsId: true };
const rootless = { takesId: false, listsId: false };

// Known limit: a registration names no build, so one a running build's action imports while a candidate loads joins the candidate's load.
it.fails(
  "1a: a running action that imports a rooted Card while a rootless candidate loads leaves the candidate's tools as its listing",
  async () => {
    const result = await run(`
    const running = await modules({
      "card.mjs": cardClass(true),
      "board.mjs": 'import { Card } from "./card.mjs";\\n' + boardClass,
      "entry.mjs": 'export { Board } from "./board.mjs";',
      // What a running action imports when it runs.
      "lazy.mjs": cardClass(true),
    });
    const candidate = await modules({
      "card.mjs": cardClass(false),
      "board.mjs": 'import { Card } from "./card.mjs";\\nawait globalThis.gates.candidate;\\n' + boardClass,
      "entry.mjs": 'export { Board } from "./board.mjs";',
    });
    const Running = await loaded(running);
    const { ayme, card } = await host(Running);
    const open = gate("candidate");
    const loading = loaded(candidate);
    await settle();
    await imported(running, "lazy.mjs");
    open();
    internal.replacePageObjects(ayme, [Running], [await loading]);
    return card();
  `);

    expect(result).toEqual(rootless);
  },
  60_000
);

/** A failed candidate's dynamic import that registers a rooted Card once
 * the gate `slow` opens, and the next build, whose Board registers after
 * the gate `next` opens when `boardWaits`, and otherwise its entry waits
 * there after Board registered. */
const failedThenNext = (boardWaits: boolean) => `
  const failed = await modules({
    "slow.mjs": "await globalThis.gates.slow;\\n" + cardClass(true),
    "entry.mjs": 'await Promise.all([import("./slow.mjs"), Promise.reject(new Error("The candidate failed."))]);',
  });
  const next = await modules({
    "card.mjs": cardClass(false),
    "board.mjs": 'import { Card } from "./card.mjs";\\n' + (${boardWaits} ? "await globalThis.gates.next;\\n" : "") + boardClass,
    "entry.mjs": 'export { Board } from "./board.mjs";\\n' + (${boardWaits} ? "" : "await globalThis.gates.next;\\n"),
  });
  const slow = gate("slow");
  const failure = await loaded(failed).then(() => "loaded", (error) => error.message);
  if (failure !== "The candidate failed.") throw new Error(failure);
  const open = gate("next");
  const loading = loaded(next);
  await settle();
  slow();
  await settle();
  open();
  return (await host(await loading)).card();
`;

// Known limit: a registration names no build, so one a failed load left running joins the next build's load.
it.fails(
  "1b: a dynamic import a failed candidate left running, settling before the next build's Board registers, leaves that build's tools as its listing",
  async () => {
    expect(await run(failedThenNext(true))).toEqual(rootless);
  },
  60_000
);

it("1b': a dynamic import a failed candidate left running, settling after the next build's Board registered, leaves that build's tools as its listing", async () => {
  expect(await run(failedThenNext(false))).toEqual(rootless);
}, 60_000);

it("2: a refused candidate leaves a rebuild's tools as its listing when the rebuild reuses a cached Card", async () => {
  const result = await run(`
    // A package the builds import from Node's module cache.
    const pkg = await modules({ "card.mjs": cardClass(true) });
    const boardOfPackage = "import { Card } from " + JSON.stringify(url(pkg, "card.mjs")) + ";\\n" + boardClass;
    const first = await modules({ "entry.mjs": boardOfPackage });
    const rebuild = await modules({ "entry.mjs": boardOfPackage });
    // The candidate builds Card from its edited source instead.
    const candidate = await modules({
      "card.mjs": cardClass(false),
      "entry.mjs": 'import { Card } from "./card.mjs";\\n' + boardClass,
    });
    const First = await loaded(first);
    const { ayme, card } = await host(First);
    const Rebuilt = await loaded(rebuild);
    internal.replacePageObjects(ayme, [First], [Rebuilt]);
    const swapped = await card();
    await loaded(candidate);
    return { swapped, afterCandidate: await card() };
  `);

  expect(result).toEqual({ swapped: rooted, afterCandidate: rooted });
}, 60_000);

// Known limit: without a loader nothing tells two builds' modules apart when they register in one turn.
it.fails(
  "3a: without a loader, two builds evaluated as Card1, Card2, Board1, Board2 leave the first build's tools as its listing",
  async () => {
    const result = await run(`
    const one = await modules({
      "card.mjs": cardClass(true),
      "board.mjs": 'import { Card } from "./card.mjs";\\n' + boardClass,
    });
    const two = await modules({
      "card.mjs": cardClass(false),
      "board.mjs": 'import { Card } from "./card.mjs";\\n' + boardClass,
    });
    const both = await modules({
      "entry.mjs": [
        "import " + JSON.stringify(url(one, "card.mjs")) + ";",
        "import " + JSON.stringify(url(two, "card.mjs")) + ";",
        "export { Board } from " + JSON.stringify(url(one, "board.mjs")) + ";",
        "import " + JSON.stringify(url(two, "board.mjs")) + ";",
      ].join("\\n"),
    });
    return (await host((await imported(both, "entry.mjs")).Board)).card();
  `);

    expect(result).toEqual(rooted);
  },
  60_000
);

// Known limit: without a loader nothing tells two builds' modules apart when they register in one turn.
it.fails(
  "3b: without a loader, an old Card and then a new file that declares Board above Card leave the new build's tools as its listing",
  async () => {
    const result = await run(`
    const old = await modules({ "card.mjs": cardClass(true) });
    // The compiler registers a file's classes after them, in the order the
    // file declares them.
    const [boardCode, boardRegistration] = boardClass.split("registerCompiledPom");
    const [cardCode, cardRegistration] = cardClass(false).split("registerCompiledPom");
    const fresh = await modules({
      "board.mjs": boardCode + cardCode + "registerCompiledPom" + boardRegistration + "registerCompiledPom" + cardRegistration,
    });
    const both = await modules({
      "entry.mjs": "import " + JSON.stringify(url(old, "card.mjs")) + ";\\nexport { Board } from " + JSON.stringify(url(fresh, "board.mjs")) + ";",
    });
    return (await host((await imported(both, "entry.mjs")).Board)).card();
  `);

    expect(result).toEqual(rootless);
  },
  60_000
);
