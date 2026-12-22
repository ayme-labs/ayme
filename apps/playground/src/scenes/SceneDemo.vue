<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from "reka-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { log } from "./log";
import type { Scene } from "./scene";

// SPIKE: one list of 30 rows with one kind of layer over it, open as the page
// loads, to compare what ayme does behind each.
const { scene } = defineProps<{ scene: Scene }>();

const items = ref(
  Array.from({ length: 30 }, (_, index) => ({
    id: index + 1,
    text: `Item ${index + 1}`,
  }))
);
const archived = ref<string[]>([]);
const newItemText = ref("");
const target = ref<{ id: number; text: string }>();
const archiveDialog = useTemplateRef("archiveDialog");
const layerOpen = ref(true);
const count = computed(() => items.value.length);

watch(newItemText, (text) => log("input", text));
watch(layerOpen, (open) => open || log("layer closed", scene));

function add() {
  const text = newItemText.value.trim();
  if (!text) return log("add refused", "empty");
  items.value.push({ id: Date.now(), text });
  log("added", text);
  newItemText.value = "";
}

function openArchive(item: { id: number; text: string }) {
  target.value = item;
  archiveDialog.value!.showModal();
  log("archive dialog opened", item.text);
}

function confirmArchive() {
  const item = target.value!;
  items.value = items.value.filter(({ id }) => id !== item.id);
  archived.value.push(item.text);
  log("archived", item.text);
  archiveDialog.value!.close();
}

onMounted(() => {
  log("loaded", scene);
  if (scene === "modal") openArchive(items.value[0]!);
});
</script>

<template>
  <main class="mx-auto max-w-2xl px-4 py-6">
    <h1 class="text-xl font-semibold">My list</h1>
    <form
      data-testid="new-item-form"
      aria-label="Add a list item"
      class="mt-4 flex gap-2"
      @submit.prevent="add"
    >
      <Input
        v-model="newItemText"
        data-testid="new-item"
        aria-label="New item"
        autocomplete="off"
      />
      <Button data-testid="add-item" type="submit">Add item</Button>
    </form>

    <h2 id="active" class="mt-6 font-medium">Active items ({{ count }})</h2>
    <ul aria-labelledby="active" class="mt-2 divide-y">
      <li
        v-for="item in items"
        :key="item.id"
        data-testid="row"
        class="flex h-14 items-center justify-between"
      >
        <span data-testid="name">{{ item.text }}</span>
        <Button
          variant="outline"
          size="sm"
          type="button"
          data-testid="archive"
          :aria-label="`Archive ${item.text}`"
          @click="openArchive(item)"
        >
          Archive
        </Button>
      </li>
    </ul>

    <h2 id="archived" class="mt-6 font-medium">
      Archived items ({{ archived.length }})
    </h2>
    <ul aria-labelledby="archived">
      <li v-for="text in archived" :key="text">{{ text }}</li>
    </ul>

    <dialog
      ref="archiveDialog"
      data-testid="archive-dialog"
      aria-labelledby="archive-title"
      class="m-auto w-full max-w-md rounded-lg border bg-background p-6 shadow-lg backdrop:bg-black/50"
      @close="log('archive dialog closed', target?.text)"
    >
      <h2 id="archive-title" class="font-semibold">Archive item</h2>
      <p class="my-4 text-sm">
        {{ target?.text }} will move to the archived list.
      </p>
      <div class="flex justify-end gap-2">
        <Button
          data-testid="confirm-archive"
          type="button"
          @click="confirmArchive"
        >
          Confirm archive
        </Button>
        <Button variant="outline" type="button" @click="archiveDialog!.close()">
          Cancel
        </Button>
      </div>
    </dialog>

    <DialogRoot v-if="scene === 'library'" v-model:open="layerOpen">
      <DialogPortal>
        <DialogOverlay class="fixed inset-0 z-40 bg-black/50" />
        <DialogContent
          class="fixed inset-x-0 top-1/4 z-50 mx-auto max-w-md rounded-lg border bg-background p-6 shadow-lg"
        >
          <DialogTitle class="font-semibold">What's new</DialogTitle>
          <DialogDescription class="my-4 text-sm">
            Lists now save as you type.
          </DialogDescription>
          <Button type="button" @click="layerOpen = false">Got it</Button>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>

    <!-- No role, no name, no mark on the page behind it. -->
    <div
      v-if="scene === 'overlay' && layerOpen"
      class="fixed inset-0 z-50 flex items-end justify-end bg-black/40 p-4"
    >
      <div class="w-64 rounded-lg border bg-background p-4">
        <p class="mb-3 text-sm">Welcome to your list.</p>
        <Button type="button" @click="layerOpen = false">Got it</Button>
      </div>
    </div>

    <div
      v-if="scene === 'footer'"
      class="fixed inset-x-0 bottom-0 z-40 flex h-24 items-center justify-center border-t bg-background"
    >
      All changes saved
    </div>

    <!-- Placed left of the viewport, as a menu that measured its trigger wrong. -->
    <DropdownMenuRoot v-if="scene === 'menu'" v-model:open="layerOpen">
      <DropdownMenuTrigger class="fixed top-0 -left-full">
        Options
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent :avoid-collisions="false">
          <DropdownMenuItem>Sort by name</DropdownMenuItem>
          <DropdownMenuItem>Sort by date</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
  </main>
</template>
