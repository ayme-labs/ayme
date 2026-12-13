<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from "vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type ListItem = {
  id: string;
  text: string;
  archived: boolean;
};

const items = ref<ListItem[]>([
  { id: "item-1", text: "Prepare launch notes", archived: false },
  { id: "item-2", text: "Review onboarding flow", archived: false },
]);
const nextItemNumber = ref(3);
const newItemText = ref("");
const inputError = ref("");
const archiveTargetId = ref<string>();
const editingItemId = ref<string>();
const editingItemText = ref("");

const activeItems = computed(() =>
  items.value.filter((item) => !item.archived)
);
const archivedItems = computed(() =>
  items.value.filter((item) => item.archived)
);
const archiveTarget = computed(() =>
  items.value.find((item) => item.id === archiveTargetId.value)
);
// A modal dialog opens in the browser's top layer, above the Inspector's
// panel wherever the panel floats or docks.
const archiveDialog = useTemplateRef("archiveDialog");
watch(
  () => archiveTarget.value !== undefined,
  (open) =>
    open ? archiveDialog.value!.showModal() : archiveDialog.value!.close()
);

function addItem() {
  const text = newItemText.value.trim();
  if (!text) {
    inputError.value = "Enter an item name first.";
    return;
  }

  items.value.push({
    id: `item-${nextItemNumber.value}`,
    text,
    archived: false,
  });
  nextItemNumber.value += 1;
  newItemText.value = "";
  inputError.value = "";
}

function openArchive(item: ListItem) {
  archiveTargetId.value = item.id;
}

// The editor replaces the name a visitor clicked, so typing goes on there.
const vFocus = { mounted: (element: HTMLElement) => element.focus() };

function startRenaming(item: ListItem) {
  editingItemId.value = item.id;
  editingItemText.value = item.text;
}

// A blank name leaves the item's name as it was.
function renameItem(item: ListItem) {
  const text = editingItemText.value.trim();
  if (text) item.text = text;
  editingItemId.value = undefined;
  editingItemText.value = "";
}

// The Enter that picks an IME candidate is not a rename. Safari ends the
// composition before it, so only its keyCode, 229, marks it there.
const picksCandidate = (event: KeyboardEvent) =>
  event.isComposing || event.keyCode === 229;

function cancelArchive() {
  archiveTargetId.value = undefined;
}

function confirmArchive() {
  const item = archiveTarget.value;
  if (!item) return;

  item.archived = true;
  archiveTargetId.value = undefined;
}
</script>

<template>
  <section aria-label="Demo application" class="grid gap-6">
    <Card>
      <CardHeader>
        <p
          class="text-xs font-semibold tracking-widest text-muted-foreground uppercase"
        >
          Demo application
        </p>
        <!--
          The heading sits inside CardTitle, not as its child: as-child joins
          classes without merging them, so CardTitle's leading-none would beat
          the heading size's line height.
        -->
        <CardTitle>
          <h2 class="text-xl tracking-tight">My list</h2>
        </CardTitle>
        <CardAction>
          <Badge variant="secondary">{{ activeItems.length }} active</Badge>
        </CardAction>
      </CardHeader>

      <CardContent>
        <form aria-label="Add a list item" @submit.prevent="addItem">
          <Label for="new-item">New item</Label>
          <div class="mt-2 flex flex-col gap-2 sm:flex-row">
            <Input
              id="new-item"
              v-model="newItemText"
              :aria-invalid="Boolean(inputError)"
              :aria-describedby="inputError ? 'new-item-error' : undefined"
              autocomplete="off"
              placeholder="e.g. Send the project update"
              class="sm:flex-1"
            />
            <Button type="submit">Add item</Button>
          </div>
          <p
            v-if="inputError"
            id="new-item-error"
            class="mt-2 text-sm text-destructive"
            role="alert"
          >
            {{ inputError }}
          </p>
        </form>
      </CardContent>
    </Card>

    <Card>
      <CardHeader>
        <CardTitle>
          <h3 id="active-items-heading" class="text-base">Active items</h3>
        </CardTitle>
        <CardAction>
          <Badge variant="secondary">{{ activeItems.length }}</Badge>
        </CardAction>
      </CardHeader>

      <CardContent>
        <ul
          v-if="activeItems.length"
          aria-labelledby="active-items-heading"
          class="divide-y"
        >
          <li
            v-for="item in activeItems"
            :key="item.id"
            class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div class="grid min-w-0 flex-1 gap-1">
              <Input
                v-if="editingItemId === item.id"
                v-focus
                v-model="editingItemText"
                aria-label="Item name"
                @blur="renameItem(item)"
                @keydown.enter="picksCandidate($event) || renameItem(item)"
              />
              <!-- The item's name, as text that renames it on click: no Button size is unpadded. -->
              <button
                v-else
                data-action="rename"
                type="button"
                class="inline-flex items-center justify-start rounded-md text-left text-sm font-medium wrap-break-word text-foreground underline-offset-4 transition-all outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                @click="startRenaming(item)"
              >
                {{ item.text }}
              </button>
              <code class="text-xs text-muted-foreground">{{ item.id }}</code>
            </div>
            <Button
              variant="outline"
              size="sm"
              data-action="archive"
              type="button"
              :aria-label="`Archive ${item.id}`"
              @click="openArchive(item)"
            >
              Archive
            </Button>
          </li>
        </ul>
        <p v-else class="text-sm text-muted-foreground">
          No active items. Add one above.
        </p>
      </CardContent>
    </Card>

    <!-- Set apart from the active list on a muted card: Card has no variant for it. -->
    <Card style="--card: var(--card-muted)">
      <CardHeader>
        <CardTitle>
          <h3 id="archived-items-heading" class="text-base">Archived items</h3>
        </CardTitle>
        <CardAction>
          <Badge variant="secondary">{{ archivedItems.length }}</Badge>
        </CardAction>
      </CardHeader>

      <CardContent>
        <ul
          v-if="archivedItems.length"
          aria-labelledby="archived-items-heading"
          class="divide-y"
        >
          <li
            v-for="item in archivedItems"
            :key="item.id"
            class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div class="grid min-w-0 flex-1 gap-1">
              <span class="font-medium text-muted-foreground">
                {{ item.text }}
              </span>
              <code class="text-xs text-muted-foreground">{{ item.id }}</code>
            </div>
            <Badge variant="secondary" data-archived-label>Archived</Badge>
          </li>
        </ul>
        <p v-else class="text-sm text-muted-foreground">
          Archived items will appear here.
        </p>
      </CardContent>
    </Card>

    <dialog
      ref="archiveDialog"
      aria-labelledby="archive-dialog-title"
      class="m-auto w-full gap-4 rounded-lg border bg-background p-6 text-foreground shadow-lg duration-200 backdrop:bg-black/50 open:grid open:animate-in open:fade-in-0 open:zoom-in-95 sm:max-w-lg"
      @close="cancelArchive"
    >
      <div class="flex flex-col gap-2 text-center sm:text-left">
        <h2
          id="archive-dialog-title"
          class="text-lg leading-none font-semibold"
        >
          Archive item
        </h2>
        <p class="text-sm text-muted-foreground">
          <strong class="font-medium text-foreground">{{
            archiveTarget?.text
          }}</strong>
          will move to the archived list.
        </p>
      </div>
      <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" type="button" @click="cancelArchive">
          Cancel
        </Button>
        <Button
          data-action="confirm-archive"
          type="button"
          @click="confirmArchive"
        >
          Confirm archive
        </Button>
      </div>
    </dialog>
  </section>
</template>
