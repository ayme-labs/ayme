/**
 * Checks the consumer docs in `docs/guide/`, the consumer skills in `skills/`,
 * every README and the Markdown files at the repository root.
 *
 *   node scripts/check-docs.mjs    check the repository, print each problem
 *
 * It fails when
 * - a relative link does not resolve to a file or directory,
 * - a link's `#fragment` into a Markdown file names no heading in it, using
 *   the anchors GitHub and the docs site give headings,
 * - a relative link in a page under `docs/guide/` leaves `docs/guide/`, since
 *   the docs site serves only that directory,
 * - a `github.com/ayme-labs/ayme/blob/main/...` or `tree/main/...` link does
 *   not resolve to a path in the repository,
 * - a page under `docs/guide/` is not linked from its index, `README.md`,
 * - a page under `docs/guide/` does not open with an H1 title followed by a
 *   one-sentence description paragraph,
 * - the README of a published package (one under `packages/` that is not
 *   private) contains a bare issue reference, a relative link or a banned
 *   phrase, since npm shows it without the repository around it,
 * - the README of a published package is over `PUBLISHED_README_WORDS` words
 *   or has no link to the docs site, or a docs-site link names no page under
 *   `docs/guide/`,
 * - a published package's source marks an API experimental that the
 *   Experimental APIs page does not list, or the page lists one that no
 *   published package marks, so the page is the only list. A declaration is marked by the TSDoc
 *   `@experimental` tag, a CLI flag by a usage-text line that opens with the
 *   flag, after any short form and argument, and whose description, on that
 *   line or the next, opens with `Experimental:`. The page lists an API as a
 *   list item that opens with a code span, by its last name, or a flag by the
 *   flag without its argument, in each package the item names in a later code
 *   span: ``- `ayme.thing(...)` in `@ayme-dev/ayme` `` lists `thing` in
 *   `@ayme-dev/ayme`, and ``- `--flag <value>` of `ayme capture` in
 *   `@ayme-dev/cli` `` lists `--flag` in `@ayme-dev/cli`. An item
 *   that names no package fails. A file a command reads or writes has nothing
 *   to carry a mark, so it is experimental with the flag or API that uses it,
 *   and that entry names it. The mark is a tag, not an `experimental` subpath
 *   export, which would break every import when the API graduates, nor a
 *   runtime flag, which every such feature would have to thread through the
 *   runtime, nor work kept in a private fork until it settles, which would
 *   add a sync to every change while the source is public anyway. Work not
 *   ready even for the mark stays unmerged on its branch, since whatever
 *   `dev` holds ships at its next release.
 * - a skill under `skills/` lacks a copy of a shared reference in
 *   `skills/shared/` in its `references/`, or a skill's copy of a guide page
 *   in `GUIDE_COPIES` is missing, or a copy differs from its source. A skill is
 *   installed as its own folder, so it ships its own copies. A guide page's
 *   copy has its relative links rewritten to `github.com/ayme-labs/ayme/blob/main/`
 *   links. `pnpm skills:sync` writes the copies.
 * - a TypeScript code block in `docs/guide/`, a published package README or
 *   `skills/ayme/` uses a constructor parameter property (`public`, `private`,
 *   `protected`, `readonly` or `override` on a constructor parameter). Vite's
 *   templates set `erasableSyntaxOnly`, which rejects that syntax. Declare the
 *   field on the class and assign it in the constructor.
 *
 * It also holds every `AGENTS.md` it walks to, and the `SKILL.md` of each skill in
 * `.agents/skills/` that `skills-lock.json` does not list (a vendored skill is
 * not ours to edit), to the same link rules and to two more:
 * - a code span that looks like a repository path (it has a `/`, no space and
 *   ends in a source or doc extension) names no file, relative to the file's
 *   folder, to that folder's `src/` or to the repository root. A path under
 *   `node_modules/`, `dist/` or `out/`, which the repository does not
 *   hold, a span with a placeholder or glob, and the paths in
 *   `PATHS_NOT_IN_THE_REPOSITORY` are left out.
 * - an `AGENTS.md` is over its word budget in `scripts/agents-word-budgets.json`,
 *   has none, or has one more than `BUDGET_SLACK` words above its count, so a
 *   cut lowers the budget in the same pull request.
 *
 * Links inside code spans and fenced code blocks are ignored. Uses only
 * `node:` modules.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const GUIDE_DIR = "docs/guide";
const SHARED_SKILL_DIR = "skills/shared";
/** Skills that ship no shared reference: nothing in them is about Page Objects. */
const SKILLS_WITHOUT_SHARED_REFERENCES = new Set(["product-surfaces"]);
/** Guide pages a skill ships a copy of. */
const GUIDE_COPIES = [
  {
    source: `${GUIDE_DIR}/guides/ayme-page-objects.md`,
    copy: "skills/ayme/references/ayme-page-objects.md",
  },
  {
    source: `${GUIDE_DIR}/guides/ayme-page-objects.md`,
    copy: "skills/ayme-capture/references/ayme-page-objects.md",
  },
];
const WORD_BUDGETS = "scripts/agents-word-budgets.json";
/** How many words a budget may stand above its file's count before the check asks for it to be lowered. */
const BUDGET_SLACK = 50;
const LOCAL_SKILLS_DIR = ".agents/skills";
const SKILLS_LOCK = "skills-lock.json";
const SOURCE_PATH =
  /\.(?:[cm]?[jt]sx?|vue|svelte|json|mdx?|html|css|ya?ml|sh|txt|mmd|tla|cfg)$/;
/** Folders a repository path names only in a consumer's project or in build output. */
const ABSENT_SEGMENTS = new Set(["node_modules", "dist", "out"]);
/**
 * Paths a file names that the repository does not hold, though they are not
 * under one of those folders, by file. An exact path
 * in one file, so a real path anywhere else is still checked.
 */
const PATHS_NOT_IN_THE_REPOSITORY = {
  "packages/recorder-window/AGENTS.md": new Set(["./window/index.html"]), // built into `dist/window/`
};
const EXPERIMENTAL_PAGE = `${GUIDE_DIR}/reference/experimental-apis.md`;
const SKIPPED_DIRS = new Set(["node_modules", "dist", "build", "build-spa"]);
const REPOSITORY_URL =
  /^https?:\/\/github\.com\/ayme-labs\/ayme\/(?:blob|tree)\/main(?:\/([^?#]*))?/;
/** The docs site, which serves `docs/guide/` with each `.md` page as `.html`. */
const DOCS_SITE = "https://ayme-labs.github.io/ayme/docs/";
/** npm shows a README as it was published, and the docs site deploys from main, so a published README keeps to what stays true for its version and links to the site for the rest. */
const PUBLISHED_README_WORDS = 120;
const BANNED_PHRASES = [
  "not published yet",
  "prototype does not certify",
  "supplied tarballs",
];

/** Each file a skill ships a copy of, with that copy's path, both relative to `root`. */
export function skillReferenceCopies(root) {
  return [...sharedSkillReferences(root), ...GUIDE_COPIES];
}

/** The text a skill's copy of `source` holds: a guide page's relative links point at the repository on GitHub. */
export function skillReferenceText(root, source) {
  const text = fs.readFileSync(path.join(root, source), "utf8");
  if (!source.startsWith(`${GUIDE_DIR}/`)) return text;
  const absolute = (target) =>
    isRelative(target)
      ? `https://github.com/ayme-labs/ayme/blob/main/${path.posix.join(path.posix.dirname(source), target)}`
      : target;
  // Inline links, titled or not, and reference definitions such as `[x]: page.md "Title"`.
  return text
    .replace(
      /\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g,
      (_, target, title) => `](${absolute(target)}${title})`
    )
    .replace(
      /^( {0,3}\[[^\]]+\]:\s*)(\S+)/gm,
      (_, label, target) => `${label}${absolute(target)}`
    );
}

/** Each shared skill reference with the copy a skill under `skills/` ships. */
function sharedSkillReferences(root) {
  const shared = path.join(root, SHARED_SKILL_DIR);
  if (!fs.existsSync(shared)) return [];
  const skills = fs
    .readdirSync(path.join(root, "skills"), { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !SKILLS_WITHOUT_SHARED_REFERENCES.has(entry.name) &&
        fs.existsSync(path.join(root, "skills", entry.name, "SKILL.md"))
    )
    .map((entry) => entry.name);
  return fs
    .readdirSync(shared)
    .filter((name) => name.endsWith(".md"))
    .flatMap((name) =>
      skills.map((skill) => ({
        source: `${SHARED_SKILL_DIR}/${name}`,
        copy: `skills/${skill}/references/${name}`,
      }))
    );
}

/** Every file under `dir`, as paths relative to `root`. */
function repositoryFiles(root, dir = "") {
  const files = [];
  for (const entry of fs.readdirSync(path.join(root, dir), {
    withFileTypes: true,
  })) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      // A directory with its own `.git` is a submodule or another repository, whose docs are not ours.
      if (
        !entry.name.startsWith(".") &&
        !SKIPPED_DIRS.has(entry.name) &&
        !fs.existsSync(path.join(root, relative, ".git"))
      )
        files.push(...repositoryFiles(root, relative));
    } else files.push(relative);
  }
  return files;
}

/** The packages npm publishes, those not marked private, as `packages/<dir>` and their npm name. */
function publishedPackages(root) {
  const packages = path.join(root, "packages");
  if (!fs.existsSync(packages)) return [];
  return fs.readdirSync(packages).flatMap((dir) => {
    const manifest = path.join(packages, dir, "package.json");
    if (!fs.existsSync(manifest)) return [];
    const { name, private: internal } = JSON.parse(
      fs.readFileSync(manifest, "utf8")
    );
    return internal ? [] : [{ dir: `packages/${dir}`, name }];
  });
}

/** How a mark is described: a CLI flag is marked in its usage text, an API by its TSDoc tag. */
function markKind(name) {
  return name.startsWith("--")
    ? "experimental in its usage text"
    : "@experimental";
}

/**
 * A usage-text line of an experimental flag: `  --flag <arg>  Experimental: …`,
 * or the description on the next line. A short form such as `-f, ` may come first.
 */
const EXPERIMENTAL_FLAG =
  /^[ \t]+(?:-\w,[ \t]+)?(--[a-z][\w-]*)(?:[ \t]+<[^>\n]*>)?(?:[ \t]+|[ \t]*\r?\n[ \t]+)Experimental:/gm;

/** Each API a published package's source marks experimental, by name and package. */
function experimentalMarks(root) {
  const marks = [];
  for (const { dir, name: pkg } of publishedPackages(root)) {
    const src = path.join(root, dir, "src");
    if (!fs.existsSync(src)) continue;
    for (const entry of fs.readdirSync(src, { recursive: true })) {
      // A test's copy of a mark is not the mark: it would hide one the source dropped.
      if (
        !/\.tsx?$/.test(entry) ||
        /\.test\.tsx?$/.test(entry) ||
        entry.includes("node_modules")
      )
        continue;
      const file = path.posix.join(dir, "src", entry.split(path.sep).join("/"));
      if (!fs.statSync(path.join(root, file)).isFile()) continue;
      const text = fs.readFileSync(path.join(root, file), "utf8");
      for (const comment of text.matchAll(/\/\*\*([\s\S]*?)\*\/\s*/g)) {
        if (!/(?:^|\s)@experimental\b/.test(comment[1])) continue;
        // The declaration the comment documents: an export, or a member.
        const declaration =
          /(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:(?:function\*?|const|let|type|interface|class|readonly)\s+)?([A-Za-z_$][\w$]*)/y;
        declaration.lastIndex = comment.index + comment[0].length;
        const name = declaration.exec(text)?.[1];
        if (name)
          marks.push({
            name,
            pkg,
            file,
            line: lineOf(text, declaration.lastIndex),
          });
      }
      for (const flag of text.matchAll(EXPERIMENTAL_FLAG))
        marks.push({
          name: flag[1],
          pkg,
          file,
          line: lineOf(text, flag.index),
        });
    }
  }
  return marks;
}

/** The APIs the Experimental APIs page lists, by their last name and the published packages the item names. */
function experimentalListing(root) {
  const page = path.join(root, EXPERIMENTAL_PAGE);
  if (!fs.existsSync(page)) return [];
  const published = publishedPackages(root).map(({ name }) => name);
  return fs
    .readFileSync(page, "utf8")
    .split("\n")
    .flatMap((text, index) => {
      if (!/^\s*[-*+]\s+`/.test(text)) return [];
      const [span, ...rest] = [...text.matchAll(/`([^`]+)`/g)].map(
        (match) => match[1]
      );
      const name = span.startsWith("--")
        ? span.split(/\s/)[0]
        : span.replace(/\(.*$/s, "").split(".").pop().trim();
      // A subpath export such as `@ayme-dev/ayme/playwright` is its package.
      const packages = published.filter((pkg) =>
        rest.some((other) => other === pkg || other.startsWith(`${pkg}/`))
      );
      return [{ name, packages, line: index + 1 }];
    });
}

/** READMEs of the packages npm publishes. */
function publishedReadmes(root) {
  return new Set(publishedPackages(root).map(({ dir }) => `${dir}/README.md`));
}

/** The text with code blocks and comments blanked, lines kept. */
function withoutBlocks(text) {
  return text
    .replace(
      /^ {0,3}((`)\2{2,}|(~)\3{2,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1(?:\2|\3)*[ \t]*$|(?![\s\S]))/gm,
      (block) => block.replace(/[^\n]/g, "")
    )
    .replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ""));
}

/** The text with code blocks, code spans and comments blanked, lines kept. */
function prose(text) {
  return withoutBlocks(text).replace(/(`+)[^\n]*?\1/g, "code");
}

/** The `SKILL.md` of each skill in `.agents/skills/` that `skills-lock.json` does not list. */
function localSkillFiles(root) {
  const skills = path.join(root, LOCAL_SKILLS_DIR);
  if (!fs.existsSync(skills)) return [];
  const lock = path.join(root, SKILLS_LOCK);
  const vendored = new Set(
    fs.existsSync(lock)
      ? Object.keys(JSON.parse(fs.readFileSync(lock, "utf8")).skills ?? {})
      : []
  );
  return fs
    .readdirSync(skills, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !vendored.has(entry.name) &&
        fs.existsSync(path.join(skills, entry.name, "SKILL.md"))
    )
    .map((entry) => `${LOCAL_SKILLS_DIR}/${entry.name}/SKILL.md`);
}

/** Code spans in `text` that look like a repository path, with their 1-based line. */
function pathSpans(text) {
  const spans = [];
  // Blanked blocks keep their line breaks only, so a line is counted in the same text the match is in.
  const stripped = withoutBlocks(text);
  for (const match of stripped.matchAll(/(`+)([^\n]*?)\1/g)) {
    const span = match[2].trim();
    // A span that opens with `@` is a package, not a path. Normalized first,
    // so `dist/../src/x.ts` is judged as the `src/x.ts` it names.
    if (
      span.includes("/") &&
      SOURCE_PATH.test(span) &&
      !/[\s<>{}*?$…:]/.test(span) &&
      !span.startsWith("@") &&
      !path.posix
        .normalize(span)
        .split("/")
        .some((segment) => ABSENT_SEGMENTS.has(segment))
    )
      spans.push({ span, line: lineOf(stripped, match.index) });
  }
  return spans;
}

/**
 * Whether a path a span names is a file: relative to the file's folder, to its
 * `src/` or to `root`.
 */
function repositoryFileExists(root, file, span) {
  const folder = path.join(root, path.dirname(file));
  return [folder, path.join(folder, "src"), root].some((base) => {
    try {
      return fs.statSync(path.join(base, span)).isFile();
    } catch {
      return false;
    }
  });
}

/** The words in a file: its runs of characters between white space, as `wc -w` counts them. */
function wordCount(text) {
  return text.match(/\S+/g)?.length ?? 0;
}

/** Problems with the word budgets of the `AGENTS.md` files `files`, as `[file, message]`. */
function budgetProblems(root, files) {
  const budgetFile = path.join(root, WORD_BUDGETS);
  const budgets = fs.existsSync(budgetFile)
    ? JSON.parse(fs.readFileSync(budgetFile, "utf8"))
    : {};
  const problems = [];
  for (const file of files) {
    const words = wordCount(fs.readFileSync(path.join(root, file), "utf8"));
    const budget = budgets[file];
    if (budget === undefined)
      problems.push([
        file,
        `has no word budget; add "${file}": ${words} to ${WORD_BUDGETS}`,
      ]);
    else if (!Number.isInteger(budget) || budget < 0)
      problems.push([
        file,
        `has the word budget ${JSON.stringify(budget)} in ${WORD_BUDGETS}, which is not a whole number; write "${file}": ${words}`,
      ]);
    else if (words > budget)
      problems.push([
        file,
        `has ${words} words, over its budget of ${budget} in ${WORD_BUDGETS}; cut the file, or raise the budget in the same pull request and say in it why the file needs the words`,
      ]);
    else if (budget > words + BUDGET_SLACK)
      problems.push([
        file,
        `has ${words} words, ${budget - words} under its budget of ${budget} in ${WORD_BUDGETS}; lower the budget to ${words} in the same pull request, so a cut stays cut`,
      ]);
  }
  for (const file of Object.keys(budgets))
    if (!files.includes(file))
      problems.push([
        WORD_BUDGETS,
        `budgets ${file}, which is not an AGENTS.md in the repository; remove the entry`,
      ]);
  return problems;
}

const LINK_PATTERNS = [
  // [text](target "title") and ![alt](target)
  /\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)]*)?\)/g,
  // [label]: target
  /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)>?/gm,
  // <a href="target"> and <img src="target">
  /\b(?:href|src)="([^"]+)"/g,
];

/** Every link target in the prose, with its 1-based line. */
function links(text) {
  const found = [];
  for (const pattern of LINK_PATTERNS)
    for (const match of text.matchAll(pattern))
      found.push({ target: match[1], line: lineOf(text, match.index) });
  return found;
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

function isRelative(target) {
  return !target.startsWith("#") && !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(target);
}

/** The repository path a link points at, or undefined for external links. */
function linkedPath(root, file, target) {
  if (isRelative(target)) {
    const local = decodeURIComponent(target.replace(/[?#].*$/, ""));
    return local.startsWith("/")
      ? path.join(root, local)
      : path.join(root, path.dirname(file), local);
  }
  const repository = REPOSITORY_URL.exec(target);
  if (repository)
    return path.join(root, decodeURIComponent(repository[1] ?? ""));
  if (target.startsWith(DOCS_SITE)) {
    const page = decodeURIComponent(
      target.slice(DOCS_SITE.length).replace(/[?#].*$/, "")
    );
    return path.join(
      root,
      GUIDE_DIR,
      page === "" || page.endsWith("/")
        ? `${page}README.md`
        : page.replace(/\.html$/, ".md")
    );
  }
  return undefined;
}

/** The anchor GitHub and the docs site give a heading's text. */
function slug(heading) {
  return (
    heading
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      // Outside code spans, drop HTML tags and the underscores of `_emphasis_`.
      .split(/(`+[^`]*`+)/)
      .map((part, index) =>
        index % 2
          ? part
          : part
              .replace(/<[^>]*>/g, "")
              .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, "")
      )
      .join("")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
      .replace(/ /g, "-")
  );
}

/** The anchors of a Markdown file's ATX and setext headings, repeats suffixed `-1`, `-2` as GitHub does. */
function anchors(raw) {
  const lines = raw.split("\n");
  const found = new Set();
  const add = (text) => {
    const base = slug(text);
    let anchor = base;
    for (let count = 1; found.has(anchor); count++) anchor = `${base}-${count}`;
    found.add(anchor);
  };
  prose(raw)
    .split("\n")
    .forEach((line, index, proseLines) => {
      if (/^ {0,3}#{1,6}(\s|$)/.test(line))
        add(lines[index].replace(/^ {0,3}#{1,6}\s*|(\s+#+)?\s*$/g, ""));
      else if (
        line.trim() !== "" &&
        /^ {0,3}(=+|-+)\s*$/.test(proseLines[index + 1] ?? "")
      )
        add(lines[index].trim());
    });
  return found;
}

/** Problems with the H1 and one-sentence description a guide page opens with. */
function pageShape(lines) {
  let index = lines.findIndex((line) => line.trim() !== "");
  if (!/^# \S/.test(lines[index] ?? ""))
    return "does not open with an H1 title";
  index++;
  while (index < lines.length && lines[index].trim() === "") index++;
  const paragraph = [];
  while (index < lines.length && lines[index].trim() !== "")
    paragraph.push(lines[index++].trim());
  const description = paragraph.join(" ");
  if (!description || /^([#>|<*+-]|\d+\.\s)/.test(description))
    return "has no description paragraph after its title";
  if (!/[.!?]$/.test(description) || /[.!?]\s+\S/.test(description))
    return "description paragraph is not one sentence";
  return undefined;
}

const TYPESCRIPT_FENCE = /^(ts|tsx|typescript|mts|cts)$/;
const PARAMETER_MODIFIERS = new Set([
  "public",
  "private",
  "protected",
  "readonly",
  "override",
]);

/** Whether `file` is a guide page, a published README or the ayme skill. */
function rejectsParameterProperties(file, published) {
  return (
    file.startsWith(`${GUIDE_DIR}/`) ||
    file.startsWith("skills/ayme/") ||
    published.has(file)
  );
}

/**
 * TypeScript fenced blocks in `text`. `line` is the 1-based line of the
 * block body's first line.
 */
function typescriptBlocks(text) {
  const blocks = [];
  const fence =
    /^ {0,3}((`)\2{2,}|(~)\3{2,})([^\n]*)\n([\s\S]*?)(?:^ {0,3}\1(?:\2|\3)*[ \t]*$|(?![\s\S]))/gm;
  for (const match of text.matchAll(fence)) {
    const lang = match[4].trim().split(/[\s{]/)[0]?.toLowerCase() ?? "";
    if (!TYPESCRIPT_FENCE.test(lang)) continue;
    const body = match[5];
    const bodyStart = text.indexOf("\n", match.index) + 1;
    blocks.push({ body, line: lineOf(text, bodyStart) });
  }
  return blocks;
}

/** Indexes in `body` of constructor parameters that declare a property. */
function parameterProperties(body) {
  const found = [];
  let i = 0;
  while (i < body.length) {
    const skipped = skipTrivia(body, i);
    if (skipped > i) {
      i = skipped;
      continue;
    }
    if (!isWord(body, i, "constructor")) {
      i++;
      continue;
    }
    i += "constructor".length;
    let cursor = skipSpaceAndComments(body, i);
    if (body[cursor] === "<") cursor = skipAngles(body, cursor);
    cursor = skipSpaceAndComments(body, cursor);
    if (body[cursor] !== "(") continue;
    const params = constructorParameters(body, cursor + 1);
    for (const param of params.list) {
      const at = parameterPropertyAt(param.text);
      if (at !== -1) found.push(param.index + at);
    }
    i = params.end;
  }
  return found;
}

/** `constructor`'s parameter list, starting just after the opening `(`. */
function constructorParameters(body, i) {
  const list = [];
  let start = i;
  let paren = 1;
  let brace = 0;
  let bracket = 0;
  let angle = 0;
  // `<` counts in a type, and in a default right after a name (`Map<`). A
  // spaced `1 < 2` in a default is a comparison, and the comma after it still
  // separates parameters.
  let inType = false;
  // A colon after the default (`ok ? 1 : 2`) is a ternary, not a type.
  let inDefault = false;
  const atParameter = () =>
    paren === 1 && brace === 0 && bracket === 0 && angle === 0;
  while (i < body.length) {
    const skipped = skipTrivia(body, i);
    if (skipped > i) {
      i = skipped;
      continue;
    }
    const char = body[i];
    if (char === "(") paren++;
    else if (char === ")") {
      paren--;
      if (paren === 0) {
        list.push({ text: body.slice(start, i), index: start });
        return { list, end: i + 1 };
      }
    } else if (char === "{") brace++;
    else if (char === "}") brace--;
    else if (char === "[") bracket++;
    else if (char === "]") bracket--;
    else if (char === ":" && !inDefault && atParameter()) inType = true;
    else if (char === "=" && body[i + 1] !== ">" && atParameter()) {
      inType = false;
      inDefault = true;
    } else if (char === "<" && (inType || /[\w$]/.test(body[i - 1] ?? "")))
      angle++;
    // The `>` of an arrow (`() => void`) does not close the generic.
    else if (char === ">" && body[i - 1] !== "=")
      angle = Math.max(0, angle - 1);
    else if (char === "," && atParameter()) {
      list.push({ text: body.slice(start, i), index: start });
      start = i + 1;
      inType = false;
      inDefault = false;
    }
    i++;
  }
  return { list, end: i };
}

/** Index of the parameter's property modifier, or -1 when it has none. */
function parameterPropertyAt(param) {
  let i = 0;
  while (i < param.length) {
    if (/\s/.test(param[i])) {
      i++;
      continue;
    }
    if (param.startsWith("//", i)) {
      const newline = param.indexOf("\n", i);
      i = newline === -1 ? param.length : newline + 1;
      continue;
    }
    if (param.startsWith("/*", i)) {
      const end = param.indexOf("*/", i + 2);
      i = end === -1 ? param.length : end + 2;
      continue;
    }
    if (param[i] === "@") {
      i = skipDecorator(param, i);
      continue;
    }
    break;
  }
  let found = -1;
  while (i < param.length) {
    const word = /^[A-Za-z_$][\w$]*/.exec(param.slice(i));
    // `readonly: boolean` names the parameter. A modifier is followed by the
    // binding: another modifier, a name, or `...`.
    if (!word || !PARAMETER_MODIFIERS.has(word[0])) break;
    const after = skipSpaceAndComments(param, i + word[0].length);
    if (!modifierContinues(param, after)) break;
    if (found === -1) found = i;
    if (param.startsWith("...", after)) break;
    i = after;
  }
  return found;
}

/** Whether the token after a modifier word makes that word a modifier. */
function modifierContinues(text, i) {
  if (text.startsWith("...", i)) return true;
  return /^[A-Za-z_$][\w$]*/.test(text.slice(i));
}

function skipDecorator(text, i) {
  i++;
  while (i < text.length && /[\w$.]/.test(text[i])) i++;
  i = skipSpaceAndComments(text, i);
  if (text[i] === "<") i = skipAngles(text, i);
  i = skipSpaceAndComments(text, i);
  if (text[i] === "(") {
    let depth = 0;
    while (i < text.length) {
      const skipped = skipTrivia(text, i);
      if (skipped > i) {
        i = skipped;
        continue;
      }
      if (text[i] === "(") depth++;
      else if (text[i] === ")") {
        depth--;
        i++;
        if (depth === 0) break;
        continue;
      }
      i++;
    }
  }
  return i;
}

function skipAngles(text, i) {
  let depth = 0;
  while (i < text.length) {
    const skipped = skipTrivia(text, i);
    if (skipped > i) {
      i = skipped;
      continue;
    }
    if (text[i] === "<") depth++;
    // The `>` of an arrow (`() => void`) does not close the generic.
    else if (text[i] === ">" && text[i - 1] !== "=") {
      depth--;
      i++;
      if (depth === 0) return i;
      continue;
    }
    i++;
  }
  return i;
}

function skipSpaceAndComments(text, i) {
  while (i < text.length) {
    const skipped = skipTrivia(text, i);
    if (skipped > i) {
      i = skipped;
      continue;
    }
    if (/\s/.test(text[i])) {
      i++;
      continue;
    }
    break;
  }
  return i;
}

/** The index after a comment, string or template that starts at `i`, else `i`. */
function skipTrivia(text, i) {
  if (text.startsWith("//", i)) {
    const newline = text.indexOf("\n", i);
    return newline === -1 ? text.length : newline + 1;
  }
  if (text.startsWith("/*", i)) {
    const end = text.indexOf("*/", i + 2);
    return end === -1 ? text.length : end + 2;
  }
  const quote = text[i];
  if (quote === "'" || quote === '"') return skipQuoted(text, i, quote);
  if (quote === "`") return skipTemplate(text, i);
  // A `/` after an operator starts a regular expression (`/[)]/`). After a
  // value, including `)`, `]` and `}`, it is division (`a / b`).
  if (
    quote === "/" &&
    text[i + 1] !== "/" &&
    text[i + 1] !== "*" &&
    regexLikely(text, i)
  )
    return skipRegex(text, i);
  return i;
}

const REGEX_PREFIX = new Set([
  "await",
  "delete",
  "return",
  "throw",
  "typeof",
  "void",
  "yield",
]);

/** Whether a `/` at `i` opens a regular expression rather than dividing. */
function regexLikely(text, i) {
  let j = i - 1;
  while (j >= 0) {
    if (/\s/.test(text[j])) {
      j--;
      continue;
    }
    if (text[j] === "/" && text[j - 1] === "*") {
      const start = text.lastIndexOf("/*", j - 1);
      j = start === -1 ? -1 : start - 1;
      continue;
    }
    break;
  }
  if (j < 0) return true;
  const char = text[j];
  if ((char === "+" || char === "-") && text[j - 1] === char) return false;
  if (!/[\w$)\]}]/.test(char)) return true;
  const word = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, j + 1));
  return word !== null && REGEX_PREFIX.has(word[0]);
}

function skipRegex(text, i) {
  i++;
  let inClass = false;
  while (i < text.length) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === "\n") return i;
    if (text[i] === "[" && !inClass) inClass = true;
    else if (text[i] === "]" && inClass) inClass = false;
    else if (text[i] === "/" && !inClass) {
      i++;
      while (i < text.length && /[a-z]/i.test(text[i])) i++;
      return i;
    }
    i++;
  }
  return i;
}

function skipQuoted(text, i, quote) {
  i++;
  while (i < text.length) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === quote) return i + 1;
    if (text[i] === "\n") return i;
    i++;
  }
  return i;
}

function skipTemplate(text, i) {
  i++;
  while (i < text.length) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === "`") return i + 1;
    if (text[i] === "$" && text[i + 1] === "{") {
      i += 2;
      let depth = 1;
      while (i < text.length && depth > 0) {
        const skipped = skipTrivia(text, i);
        if (skipped > i) {
          i = skipped;
          continue;
        }
        if (text[i] === "{") depth++;
        else if (text[i] === "}") depth--;
        i++;
      }
      continue;
    }
    i++;
  }
  return i;
}

function isWord(text, i, word) {
  if (!text.startsWith(word, i)) return false;
  const ident = /[\w$]/;
  return !(
    (i > 0 && ident.test(text[i - 1])) ||
    ident.test(text[i + word.length] ?? "")
  );
}

/** Every docs problem under `root`, as `file:line: message` strings. */
export function checkDocs(root) {
  const problems = [];
  const report = (file, line, message) =>
    problems.push(`${file}:${line}: ${message}`);
  const published = publishedReadmes(root);
  const files = repositoryFiles(root);
  const all = files.filter((file) => file.endsWith(".md"));
  const pages = all.filter((file) => file.startsWith(`${GUIDE_DIR}/`));
  const checked = all.filter(
    (file) =>
      path.posix.basename(file) === "README.md" ||
      !file.includes("/") ||
      file.startsWith("skills/") ||
      pages.includes(file)
  );
  const agents = all.filter(
    (file) => path.posix.basename(file) === "AGENTS.md"
  );
  const agentsOrSkills = new Set([...agents, ...localSkillFiles(root)]);
  checked.push(
    ...[...agentsOrSkills].filter((file) => !checked.includes(file))
  );
  const indexed = new Set();
  const anchorsOf = new Map();
  const hasAnchor = (linked, fragment) => {
    if (!anchorsOf.has(linked))
      anchorsOf.set(linked, anchors(fs.readFileSync(linked, "utf8")));
    try {
      return anchorsOf.get(linked).has(decodeURIComponent(fragment));
    } catch {
      return false; // a malformed escape such as `%` names no heading
    }
  };

  for (const file of checked) {
    const raw = fs.readFileSync(path.join(root, file), "utf8");
    const text = prose(raw);
    const isPublished = published.has(file);
    if (rejectsParameterProperties(file, published)) {
      for (const block of typescriptBlocks(raw)) {
        for (const at of parameterProperties(block.body))
          report(
            file,
            block.line + lineOf(block.body, at) - 1,
            "constructor parameter property, which erasableSyntaxOnly rejects; declare the field on the class and assign it in the constructor"
          );
      }
    }
    if (agentsOrSkills.has(file))
      for (const { span, line } of pathSpans(raw))
        if (
          !PATHS_NOT_IN_THE_REPOSITORY[file]?.has(span) &&
          !repositoryFileExists(root, file, span)
        )
          report(
            file,
            line,
            `\`${span}\` names no file, relative to this folder, its src/ or the repository root`
          );
    for (const { target, line } of links(text)) {
      const linked = linkedPath(root, file, target);
      if (linked !== undefined && !fs.existsSync(linked))
        report(file, line, `link does not resolve: ${target}`);
      const fragment = /#(.+)$/.exec(target)?.[1];
      const anchored = target.startsWith("#") ? path.join(root, file) : linked;
      if (
        fragment !== undefined &&
        anchored?.endsWith(".md") &&
        fs.existsSync(anchored) &&
        !hasAnchor(anchored, fragment)
      )
        report(file, line, `link names no heading in its target: ${target}`);
      if (
        pages.includes(file) &&
        isRelative(target) &&
        fs.existsSync(linked) &&
        path.relative(path.join(root, GUIDE_DIR), linked).split(path.sep)[0] ===
          ".."
      )
        report(
          file,
          line,
          `link leaves ${GUIDE_DIR}, the docs site cannot serve it; use a github.com/ayme-labs/ayme/blob/main/ link: ${target}`
        );
      if (file === `${GUIDE_DIR}/README.md` && linked !== undefined)
        indexed.add(path.relative(root, linked).split(path.sep).join("/"));
      if (isPublished && isRelative(target))
        report(
          file,
          line,
          `relative link in a published README, npm cannot resolve it: ${target}`
        );
    }
    if (pages.includes(file)) {
      const problem = pageShape(text.split("\n"));
      if (problem) report(file, 1, problem);
    }
    if (isPublished) {
      const words = raw.split(/\s+/).filter(Boolean).length;
      if (words > PUBLISHED_README_WORDS)
        report(
          file,
          1,
          `published README has ${words} words, over ${PUBLISHED_README_WORDS}; npm keeps it until the next release, so link to the docs site instead`
        );
      if (!links(text).some(({ target }) => target.startsWith(DOCS_SITE)))
        report(file, 1, `published README does not link to ${DOCS_SITE}`);
      for (const match of text.matchAll(/(?<![\w&/])#\d+\b/g))
        report(
          file,
          lineOf(text, match.index),
          `bare issue reference in a published README: ${match[0]}`
        );
      const lower = text.toLowerCase();
      for (const phrase of BANNED_PHRASES) {
        const at = lower.indexOf(phrase);
        if (at !== -1)
          report(
            file,
            lineOf(text, at),
            `banned phrase in a published README: "${phrase}"`
          );
      }
    }
  }

  for (const [file, message] of budgetProblems(root, agents))
    report(file, 1, message);

  for (const page of pages)
    if (page !== `${GUIDE_DIR}/README.md` && !indexed.has(page))
      report(page, 1, `page is not listed in ${GUIDE_DIR}/README.md`);

  const marks = experimentalMarks(root);
  const listing = experimentalListing(root);
  const listed = new Set(
    listing.flatMap(({ name, packages }) =>
      packages.map((pkg) => `${name} ${pkg}`)
    )
  );
  const marked = new Set(marks.map(({ name, pkg }) => `${name} ${pkg}`));
  for (const { name, pkg, file, line } of marks)
    if (!listed.has(`${name} ${pkg}`))
      report(
        file,
        line,
        `\`${name}\` in ${pkg} is marked ${markKind(name)} but not listed in ${EXPERIMENTAL_PAGE}`
      );
  for (const { name, packages, line } of listing) {
    if (packages.length === 0)
      report(
        EXPERIMENTAL_PAGE,
        line,
        `lists \`${name}\` without naming a published package it is in`
      );
    for (const pkg of packages)
      if (!marked.has(`${name} ${pkg}`))
        report(
          EXPERIMENTAL_PAGE,
          line,
          `lists \`${name}\` in ${pkg}, which does not mark it ${markKind(name)}`
        );
  }

  for (const { source, copy } of skillReferenceCopies(root)) {
    const copied = path.join(root, copy);
    if (!fs.existsSync(path.join(root, source))) {
      if (fs.existsSync(copied))
        report(
          copy,
          1,
          `copies ${source}, which does not exist; remove the copy or fix the source`
        );
      continue;
    }
    if (
      !fs.existsSync(copied) ||
      fs.readFileSync(copied, "utf8") !== skillReferenceText(root, source)
    )
      report(
        copy,
        1,
        `differs from ${source}; run pnpm skills:sync and commit the copy`
      );
  }

  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const problems = checkDocs(root);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(`docs check: ${problems.length} problem(s)`);
    process.exit(1);
  }
  console.log("docs check: ok");
}
