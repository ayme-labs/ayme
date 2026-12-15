# Project setup

Set a project up so the `ayme` command can run its Page Objects. Ask the user
before you install, remove or change a package.

## Install the packages

1. Install the `ayme` command, `@ayme-dev/cli`, and Playwright as dev
   dependencies. The command supports Playwright 1.62 to 1.65, and the quotes
   keep npm to that range:

   ```sh
   npm install -D @ayme-dev/cli "@playwright/test@>=1.62 <1.66"
   ```

2. Add `@ayme-dev/ayme` as a dev dependency at the same version as
   `@ayme-dev/cli`, which `npm ls @ayme-dev/cli` prints:
   `npm install -D @ayme-dev/ayme@<version>`. When a version does not fit,
   the command does not start, and says which version to install.

3. The command compiles the Page Objects with the project's own TypeScript.
   If the project has none, install it: `npm install -D typescript`. With
   TypeScript 7, also install `@typescript/typescript6`.

4. For `ayme open`, which starts its own browser, install Chromium for the
   project's Playwright once: `npx playwright install chromium`.

## Set up the `ayme` folder

`ayme/` sits at the project's root, beside `package.json`.

1. Put the Page Objects in `ayme/pom/`. Files inside `ayme/` import each other
   by relative path.

2. Add `ayme/tsconfig.json`. It gives the folder the app's compiler options,
   so the `ayme` command, the type check and the editor compile the Page
   Objects the same way:

   ```jsonc
   // ayme/tsconfig.json
   {
     "extends": "../tsconfig.json",
     "include": ["**/*.ts"],
   }
   ```

   `extends` names the tsconfig that holds the app's compiler options, which
   is often not the root `tsconfig.json`: extending a file that only lists
   references leaves the Page Objects without the app's options. Where each
   framework's template keeps them:

   | Project                                | `extends`                                                              |
   | -------------------------------------- | ---------------------------------------------------------------------- |
   | Vite's React, Vue and Svelte templates | `../tsconfig.app.json`                                                 |
   | SvelteKit                              | `../tsconfig.json`                                                     |
   | Angular                                | `../tsconfig.json`                                                     |
   | Next.js                                | `../tsconfig.json`, with `"compilerOptions": { "incremental": false }` |
   | Nuxt                                   | `../.nuxt/tsconfig.app.json`                                           |

   When the project keeps them elsewhere, such as `paths` added to
   `tsconfig.app.json`, extend that file. The tsconfig it extends must turn
   `experimentalDecorators` on. No other tsconfig needs to include `ayme/`,
   unless it has `composite` on, as below.

3. Add the `#pom/*` alias to `package.json`, so app code and tests import the
   Page Objects the same way from any folder, such as
   `import { ProjectsPage } from "#pom/ProjectsPage"`:

   ```json
   { "imports": { "#pom/*": "./ayme/pom/*.ts" } }
   ```

4. Add `tsc --noEmit -p ayme` after the project's type check command. The
   app's own type check sees only the Page Objects the app imports; this one
   checks the whole folder:

   ```json
   { "scripts": { "typecheck": "tsc -b && tsc --noEmit -p ayme" } }
   ```

5. List the page classes, the ones that take a `Page`, in
   `ayme/page-objects.ts`. Its default export is an array of them:

   ```ts
   // ayme/page-objects.ts
   import type { AymeOptions } from "@ayme-dev/ayme";

   import { ProjectsPage } from "./pom/ProjectsPage";

   export default [ProjectsPage] satisfies AymeOptions["pageObjects"];
   ```

6. Add `ayme/.gitignore` with the line `recordings/`, and commit it. The
   Recorder adds that line itself, but when it writes the file first, it also
   adds a `.gitignore` line, which hides the file from git: remove that line.

Four kinds of project need one thing more:

- **Next.js.** Its tsconfig turns `incremental` on, and without
  `"incremental": false` the type check writes `ayme/tsconfig.tsbuildinfo`.
- **Nuxt and SvelteKit.** They generate the tsconfig the chain ends in: Nuxt
  in `.nuxt/`, SvelteKit 2 in `.svelte-kit/` and SvelteKit 3 in
  `node_modules/$app/`. Their dev server and build write it, and so do
  `nuxt prepare` and `svelte-kit sync`. In a fresh clone, run one of those
  before the type check, which cannot read the folder's tsconfig without it.
  SvelteKit 3's template runs `svelte-kit sync` on `npm install` already.
- **A tsconfig with `composite` on.** Add `"ayme"` to its `include`: `tsc -b`
  fails with TS6307 on a Page Object the app imports from outside that list.
  Then turn `composite` and `incremental` off in `ayme/tsconfig.json`:

  ```jsonc
  // ayme/tsconfig.json
  {
    "extends": "../tsconfig.app.json",
    "compilerOptions": { "composite": false, "incremental": false },
    "include": ["**/*.ts"],
  }
  ```

  With either on, `tsc --noEmit -p ayme` writes build info: into the app's own
  file when the app's tsconfig sets `tsBuildInfoFile`, as Vite's templates
  do, and into `ayme/tsconfig.tsbuildinfo` otherwise. In the app's file,
  `composite` also makes the next `tsc -b` pass without checking the app's
  own files again.

- **A project with no tsconfig to extend**, such as one that only drives a
  site it does not build. Put the compiler options in `ayme/tsconfig.json`
  itself:

  ```json
  {
    "compilerOptions": {
      "target": "ES2022",
      "module": "ESNext",
      "moduleResolution": "Bundler",
      "strict": true,
      "skipLibCheck": true,
      "experimentalDecorators": true,
      "noEmit": true
    },
    "include": ["**/*.ts"]
  }
  ```

## Move Page Objects from another folder

The steps are the same from any folder, such as `src/pom/`,
`playwright/pom/` or `.ayme/` from an unreleased build of ayme.

1. Move the files to `ayme/pom/` and add `ayme/tsconfig.json`, as above.
2. Add the `#pom/*` alias, as above, and change every import of them in app
   code and tests to it. Imports between the files in `ayme/` stay relative.
   Search for the old folder's name as well: another alias, such as
   `$lib/pom/…` or `@pom/…`, and a path in a string, such as
   `new URL("../playwright/pom/…", import.meta.url)`, still point at it.
3. Remove the old folder from the `include` and the `paths` of the other
   tsconfigs.

From `.ayme/`, move the folder's other files to `ayme/` as they are,
`page-objects.ts` among them, but leave `recordings/` behind and tell the
user to record again: a recording names its trace by the path it was saved
under, so the Recorder does not find the trace of a moved one.
