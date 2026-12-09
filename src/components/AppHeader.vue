<script setup lang="ts">
import { useStore } from "@/store";
import { cn, debounce } from "@/utils/lib";
import IconButton from "./IconButton.vue";

const store = useStore();
const debouncedDownload = debounce(store.handleDownloadMarkdownFile);
const emit = defineEmits<{ share: []; }>();
</script>

<template>
  <header class="header-footer border-b-2">
    <h1 class="motion-preset-rebound-right motion-delay-75">
      <a href="/"
         :class="cn('font-sans font-bold text-neutral-700 dark:text-neutral-200', 'text-lg', 'sm:text-xl', 'md:text-2xl',
          'hover:motion-preset-confetti')">
        Prevue<span
              :class="cn('font-sans font-bold text-[--vue-color-primary]', 'text-lg', 'sm:text-xl', 'md:text-2xl')">MD</span>
      </a>
    </h1>
    <h2 :class="cn('text-neutral-500 dark:text-neutral-400', 'pl-2', 'mt-4', 'font-medium', 'text-sm', 'sm:text-base',
      'motion-preset-blur-up-md motion-delay-500', 'hidden lg:block')">
      Real-time
      <a :class="cn(
        'underline cursor-help',
        'hover:text-neutral-600 dark:hover:text-neutral-500 transition-colors ease duration-200'
      )"
         href="https://commonmark.org/help/"
         target="_blank"
         rel="noopener noreferrer">
        Markdown</a> editor
    </h2>
    <div class="flex gap-2">
      <IconButton @click="store.toggleTheme"
                  :icon="store.getTheme === 'dark' ? 'sun' : 'moon'"
                  class="motion-preset-rebound-left motion-delay-100"
                  variant="primary"
                  :tooltip="store.getTheme === 'dark' ? 'Light Mode' : 'Dark Mode'"
                  size="md" />
      <IconButton @click="emit('share')"
                  :disabled="!store.getMarkdown"
                  icon="share"
                  label="Share file"
                  hover-animation="seesaw"
                  class="motion-preset-rebound-left motion-delay-150 mb-0 mr-0 rounded-md
                         px-2 py-1.5 text-xs font-semibold sm:px-3 sm:py-2 sm:text-sm
                         drop-shadow-sm
                         border-2 border-neutral-300 dark:border-neutral-400
                         text-neutral-800 dark:text-neutral-200
                         bg-transparent dark:bg-transparent
                         hover:bg-neutral-200 dark:hover:bg-neutral-800
                         transition-colors duration-200"
                  variant="secondary"
                  tooltip="Share"
                  size="md" />
      <IconButton @click="debouncedDownload"
                  :disabled="!store.getMarkdown"
                  icon="download"
                  class="motion-preset-rebound-left motion-delay-200"
                  variant="primary"
                  tooltip="Download"
                  size="md" />
    </div>
  </header>
</template>
