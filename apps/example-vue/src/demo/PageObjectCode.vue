<script setup lang="ts">
import { ref, watchEffect } from "vue";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import listPage from "../../ayme/pom/ListPage.ts?raw";
import listItem from "../../ayme/pom/ListItem.ts?raw";
import archiveDialog from "../../ayme/pom/ArchiveDialog.ts?raw";
import appComponent from "../../ayme/pom/AppComponent.ts?raw";
import appPage from "../../ayme/pom/AppPage.ts?raw";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

// The Page Object files are shown as they are in the repository; the
// verifier in scripts/verify-browser-output.mjs names the same files. The
// wiring is App.vue as the Vue guide sets it up, not with the playground's
// own options; the closing tag is split so the SFC compiler doesn't end this
// block at it.
const wiring = `<script setup lang="ts">
import { useAyme } from "@ayme-dev/vue";
import { ListPage } from "#pom/ListPage";

useAyme({
  pageObjects: [ListPage],
  inspector: import.meta.env.DEV,
});
</${"script"}>`;

const files = [
  { name: "ListPage.ts", lang: "typescript", code: listPage },
  { name: "ListItem.ts", lang: "typescript", code: listItem },
  { name: "ArchiveDialog.ts", lang: "typescript", code: archiveDialog },
  { name: "AppComponent.ts", lang: "typescript", code: appComponent },
  { name: "AppPage.ts", lang: "typescript", code: appPage },
  { name: "App.vue", lang: "vue", code: wiring, note: "wiring" },
] as const;

const highlighter = createHighlighterCore({
  themes: [import("shiki/themes/github-light.mjs")],
  langs: [import("shiki/langs/typescript.mjs"), import("shiki/langs/vue.mjs")],
  engine: createJavaScriptRegexEngine(),
});

/** The lines that make a class a Page Object, an action a tool, or wire it in. */
const aymeLine = /^\s*(@ayme\b|useAyme\(|pageObjects:)/;

const selected = ref<string>(files[0].name);
const html = ref("");

// Shiki's markup is styled by classes it is given here, since the app has no
// stylesheet of its own: line numbers, and the lines that make it a Page Object.
const lineClass =
  "inline-block w-full pr-6 before:inline-block before:w-11 before:pr-4 before:text-right before:text-muted-foreground/60 before:content-[counter(line)] before:[counter-increment:line]";
const aymeLineClass = "bg-accent shadow-[inset_2px_0_0_var(--ring)]";

let latest = 0;
watchEffect(async () => {
  const { code, lang } = files.find((f) => f.name === selected.value)!;
  const request = ++latest;
  const lines = code.trimEnd().split("\n");
  const rendered = (await highlighter).codeToHtml(lines.join("\n"), {
    lang,
    theme: "github-light",
    transformers: [
      {
        pre(node) {
          this.addClassToHast(
            node,
            "overflow-x-auto bg-transparent! py-4 [counter-reset:line]"
          );
        },
        line(node, line) {
          this.addClassToHast(node, lineClass);
          if (aymeLine.test(lines[line - 1]!))
            this.addClassToHast(node, aymeLineClass);
        },
      },
    ],
  });
  // A slower earlier file doesn't overwrite the one chosen since.
  if (request === latest) html.value = rendered;
});
</script>

<template>
  <section
    aria-label="Page Object code"
    class="flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm"
  >
    <p class="max-w-xl px-4 pt-4 text-sm text-muted-foreground sm:px-6">
      The Playwright Page Objects behind this list. Each
      <code class="rounded bg-muted px-1 py-0.5 text-xs text-foreground"
        >@ayme.action</code
      >
      method becomes a tool you can run from the inspector.
    </p>
    <Tabs v-model="selected" class="mt-4 min-h-0 flex-1">
      <!-- The tab list scrolls inside the side padding. -->
      <div class="mb-1 flex px-3 sm:px-5">
        <TabsList aria-label="Files" class="justify-start overflow-x-auto">
          <TabsTrigger
            v-for="f in files"
            :key="f.name"
            :value="f.name"
            class="flex-none"
          >
            <span class="font-mono text-xs">{{ f.name }}</span
            ><span v-if="'note' in f" class="text-xs text-muted-foreground"
              >· {{ f.note }}</span
            >
          </TabsTrigger>
        </TabsList>
      </div>
      <!-- The panel Tab focuses is the one that scrolls, so the arrow keys
           scroll the code. Its top rule stays put while the code scrolls. -->
      <TabsContent
        v-for="f in files"
        :key="f.name"
        :value="f.name"
        class="min-h-0 overflow-y-auto"
      >
        <div class="min-h-full bg-muted/30 text-code leading-relaxed">
          <div class="sticky top-0 border-t" />
          <div v-html="html" />
        </div>
      </TabsContent>
    </Tabs>
  </section>
</template>
