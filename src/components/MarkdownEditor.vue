<script setup lang="ts">
import { useScrollSync } from '@/composables/useScrollSync';
import { useStore } from "@/store";
import { IconLibrary } from '@/utils/icons';
import { cn, debounce } from "@/utils/lib";
import type { MarkdownStats } from '@/utils/stats';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import AppTooltip from "./AppTooltip.vue";
import IconButton from "./IconButton.vue";

const store = useStore();
const toast = useToast();

const MARKDOWN_FILE_EXTENSION = /\.md$/i;

function isMarkdownFile(file: File): boolean {
  return MARKDOWN_FILE_EXTENSION.test(file.name);
}

function decodeMarkdown(bytes: ArrayBuffer): string | null {
  try {
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return content.includes('\u0000') ? null : content;
  } catch {
    return null;
  }
}

const debouncedParse = debounce((markdown: unknown) => {
  store.handleParseMarkdown(markdown as string);
}, 300);

const fileInputRef = ref<HTMLInputElement | null>(null);

const handleImport = (): void => {
  fileInputRef.value?.click();
};

const handleFileSelected = (event: Event): void => {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];

  target.value = '';
  if (!file) return;

  if (!isMarkdownFile(file)) {
    toast.error('Only Markdown (.md) files can be imported.');
    return;
  }

  debouncedParse.cancel();

  const reader = new FileReader();
  reader.onload = (e: ProgressEvent<FileReader>) => {
    const result = e.target?.result;
    const content = result instanceof ArrayBuffer ? decodeMarkdown(result) : null;

    if (content === null) {
      toast.error('Only Markdown (.md) files can be imported.');
      return;
    }

    store.setMarkdown(content);
    store.handleParseMarkdown(content);
  };
  reader.onerror = () => toast.error('Failed to read the selected file.');
  reader.readAsArrayBuffer(file);
};

const handleInput = (event: Event): void => {
  const markdownInput: string = (event.target as HTMLTextAreaElement).value;
  if (markdownInput === store.getMarkdown) return;

  store.setMarkdown(markdownInput);
  debouncedParse(markdownInput);
};
const handleClearInput = (): void => {
  debouncedParse.cancel();
  store.clearMarkdown();
};

const editorStats = ref<MarkdownStats>({ characters: 0, words: 0 });

function formatCount(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

const editorStatsLabel = computed(() =>
  `(${formatCount(editorStats.value.words, 'word')}, ${formatCount(editorStats.value.characters, 'char')})`
);

function updateEditorStats(): void {
  editorStats.value = store.getMarkdownStats;
}

const debouncedUpdateEditorStats = debounce(updateEditorStats, 150);

const draftSavedIcon = IconLibrary('pencil', 'sm', 'secondary', 'default');
const resetButtonRef = ref<HTMLElement | null>(null);
const editorRef = ref<HTMLTextAreaElement | null>(null);
const { onScroll, syncScroll } = useScrollSync(editorRef);

onMounted(() => {
  updateEditorStats();

  if (store.getMarkdown) {
    resetButtonRef.value?.querySelector('button')?.focus();
    return;
  }

  editorRef.value?.focus();
});

onBeforeUnmount(() => {
  debouncedUpdateEditorStats.cancel();
  store.flushDraft();
});

watch(() => store.getMarkdown, () => debouncedUpdateEditorStats());

const emit = defineEmits<{ scroll: [percentage: number]; }>();
const props = defineProps<{ scrollPercentage: number; }>();

watch(() => props.scrollPercentage, syncScroll);
</script>

<template>
  <div class="flex flex-col h-full p-1">
    <div class="flex justify-between items-center">
      <div class="flex items-baseline gap-1">
        <h3 class="sub-heading">Editor</h3>
        <div class="flex items-baseline gap-2 ml-1">
          <span class="text-sm text-neutral-500"
                aria-live="polite">{{ editorStatsLabel }}</span>
          <AppTooltip v-if="store.getIsDraftRestored"
                      text="Draft restored"
                      direction="bottom"
                      class="self-center">
            <span class="inline-flex rounded-sm text-neutral-400 dark:text-neutral-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                  tabindex="0"
                  role="img"
                  aria-label="Draft restored"
                  v-html="draftSavedIcon" />
          </AppTooltip>
        </div>
      </div>
      <div class="flex gap-2">
        <IconButton icon="upload"
                    @click="handleImport"
                    tooltip="Import"
                    variant="secondary"
                    size="md" />
        <span ref="resetButtonRef"
              class="inline-flex">
          <IconButton :disabled="!store.getMarkdown"
                      @click="handleClearInput"
                      :state="!store.getMarkdown ? 'disabled' : 'default'"
                      icon="reset"
                      tooltip="Reset"
                      variant="secondary"
                      size="md" />
        </span>
      </div>
    </div>
    <textarea ref="editorRef"
              placeholder="✏️ Start typing to edit and preview your Markdown in real-time.

📝 You can also paste existing content or import a .md file."
              :class="cn('markdown-container', 'resize-none', 'text-sm font-mono font-normal', 'flex-1', 'w-full')"
              :value="store.getMarkdown"
              @input="handleInput"
              @scroll="() => onScroll(p => emit('scroll', p))">
    </textarea>
    <input ref="fileInputRef"
           type="file"
           accept=".md,text/markdown"
           class="hidden"
           @change="handleFileSelected">
  </div>
</template>
