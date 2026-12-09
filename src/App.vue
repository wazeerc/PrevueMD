<script setup lang="ts">
import PrevueMD from "@/components/PrevueMD.vue";
import SharedDocumentView from "@/components/SharedDocumentView.vue";
import { useStore } from "@/store";
import { parseShareHash } from "@/utils/share";
import { onBeforeUnmount, onMounted, ref } from "vue";

const store = useStore();
const shareToken = ref<string | null>(parseShareHash(window.location.hash));

function syncShareToken(): void {
  shareToken.value = parseShareHash(window.location.hash);
}

function handleOpenInEditor(markdown: string): void {
  const replacesCurrentNote = (store.getMarkdown ?? '').trim().length > 0;
  const confirmation = [
    'Continue in the editor?',
    '',
    'The shared note is not added to the local draft cache, and remote images in it will load in the editor preview.',
    replacesCurrentNote ? 'This will replace the note currently in your editor.' : '',
  ].filter(Boolean).join('\n');

  if (!window.confirm(confirmation)) return;

  store.setMarkdown(markdown, { persistDraft: false });
  void store.handleParseMarkdown(markdown);
  history.replaceState(null, "", window.location.pathname + window.location.search);
  shareToken.value = null;
}

onMounted(() => window.addEventListener("hashchange", syncShareToken));
onBeforeUnmount(() => window.removeEventListener("hashchange", syncShareToken));
</script>

<template>
  <SharedDocumentView v-if="shareToken"
                      :key="shareToken"
                      :token="shareToken"
                      @open-in-editor="handleOpenInEditor" />
  <PrevueMD v-else />
</template>
