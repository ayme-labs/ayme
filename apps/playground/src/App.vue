<script setup lang="ts">
import { defineAsyncComponent, ref, useTemplateRef, watch } from "vue";
import { track } from "./analytics";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import ListDemo from "./demo/ListDemo.vue";
import { hostFailure } from "./host/failure";

// The highlighter loads with the code view, not with the app.
const PageObjectCode = defineAsyncComponent(
  () => import("./demo/PageObjectCode.vue")
);

// The app and its Page Object code sit side by side in a strip the switch
// scrolls. The app stays on the page while the code shows, a scroll away,
// so a tool run from the Inspector still acts on it, and acting on it
// scrolls it back into view.
type View = "app" | "code";
const view = ref<View>("app");
const codeOpened = ref(false);
const panes = useTemplateRef("panes");
watch(view, (next) => track({ event: "playground_view_switch", view: next }));

function show(next: View) {
  view.value = next;
  if (next === "code") codeOpened.value = true;
  const strip = panes.value!;
  strip.scrollLeft = next === "code" ? strip.scrollWidth : 0;
}

// Only a tool acting on the app scrolls the strip back by itself: the
// switch follows it.
function followScroll() {
  if (panes.value!.scrollLeft <= 0) view.value = "app";
}
</script>

<template>
  <div class="min-h-svh">
    <!-- As wide as the page: the viewport, less the dock's room when the
         Inspector is docked to a side. -->
    <div class="px-4 py-8 sm:px-6 sm:py-10">
      <!-- ayme reads and acts on the demo alone, not on what is around it. -->
      <header class="mb-6" data-ayme-exclude>
        <p
          class="text-xs font-semibold tracking-widest text-muted-foreground uppercase"
        >
          ayme
        </p>
        <h1 class="mt-2 text-3xl font-semibold tracking-tight text-balance">
          Playground
        </h1>
        <p class="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          A small list app with ayme's Inspector over it. The Inspector shows
          the Page Objects that describe the app. Run one of their actions from
          it, watch the app change, and read what ayme did in the Runs log.
          Nothing to install.
        </p>
        <p
          v-if="hostFailure"
          role="alert"
          class="mt-4 rounded-xl border border-destructive/50 px-4 py-3 text-sm text-destructive"
        >
          ayme could not start in this page: {{ hostFailure }}
        </p>
      </header>

      <main
        aria-label="Playground"
        class="rounded-xl border bg-muted/40 p-4 sm:p-6"
      >
        <!-- The switch beside its label, at the left: where the panel floats,
             it starts at the top right. -->
        <div class="mb-4 flex flex-wrap items-center gap-3" data-ayme-exclude>
          <p
            class="text-xs font-semibold tracking-widest text-muted-foreground uppercase"
          >
            Playground
          </p>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="View"
            :model-value="view"
            @update:model-value="(next) => next && show(next as View)"
          >
            <ToggleGroupItem value="app">App</ToggleGroupItem>
            <ToggleGroupItem value="code">Page Object code</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <!-- Snapped, so the pane shown stays aligned when the strip resizes. -->
        <div
          ref="panes"
          class="flex snap-x snap-mandatory gap-6 overflow-x-hidden"
          @scroll="followScroll"
        >
          <ListDemo class="w-full flex-none snap-start" />
          <!-- As tall as the app: the code scrolls inside it. -->
          <div class="relative w-full flex-none snap-start" data-ayme-exclude>
            <PageObjectCode v-if="codeOpened" class="absolute inset-0" />
          </div>
        </div>
      </main>
    </div>
  </div>
</template>
