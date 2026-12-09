<script setup lang="ts">
import { useStore } from '@/store';
import { IconLibrary } from '@/utils/icons';
import { copyToClipboard } from '@/utils/lib';
import { parseMarkdown } from '@/utils/markdown-parser';
import {
  formatShareExpiry,
  inspectShareToken,
  openShareToken,
  shareErrorMessage,
  ShareLinkError,
  type SharePayload,
  type ShareTokenInfo,
} from '@/utils/share';
import { sanitizeSharedMarkup } from '@/utils/share-sanitizer';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import IconButton from './IconButton.vue';

type ViewStatus = 'loading' | 'password' | 'ready' | 'expired' | 'error';

const props = defineProps<{ token: string; }>();
const emit = defineEmits<{ openInEditor: [markdown: string]; }>();

const store = useStore();
const status = ref<ViewStatus>('loading');
const tokenInfo = ref<ShareTokenInfo | null>(null);
const payload = ref<SharePayload | null>(null);
const markup = ref('');
const blockedRemoteImages = ref(0);
const allowRemoteImages = ref(false);
const errorText = ref('');
const expiredAt = ref<number | null>(null);
const password = ref('');
const passwordError = ref('');
const showPassword = ref(false);
const isUnlocking = ref(false);
const passwordInputRef = ref<HTMLInputElement | null>(null);
const articleRef = ref<HTMLElement | null>(null);
const statusMessage = ref('');

let parsedMarkup = '';
let disposed = false;
let statusTimeout: ReturnType<typeof setTimeout> | null = null;

const previousTitle = typeof document === 'undefined' ? '' : document.title;
let previousRobotsContent: string | null = null;

const lockIcon = IconLibrary('lock', 'lg', 'secondary', 'default');
const dangerIcon = IconLibrary('warning', 'lg', 'secondary', 'default');
const clockIcon = IconLibrary('clock', 'sm', 'secondary', 'default');
const imageIcon = IconLibrary('image', 'sm', 'secondary', 'default');
const shieldIcon = IconLibrary('lock', 'sm', 'secondary', 'default');
const shareIcon = IconLibrary('share', 'sm', 'secondary', 'default');

const expiryLabel = computed(() => (payload.value ? formatShareExpiry(payload.value.expiresAt) : ''));
const expiryTitle = computed(() => {
  const expiresAt = payload.value?.expiresAt;
  if (!expiresAt) return 'This file does not expire.';

  return `Expires ${new Date(expiresAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })}`;
});
const expiredDateLabel = computed(() => {
  if (expiredAt.value === null) return '';

  return new Date(expiredAt.value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
});
const isPasswordProtected = computed(() => tokenInfo.value?.passwordProtected ?? false);
const hasContent = computed(() => (payload.value?.markdown.trim().length ?? 0) > 0);

watch([status, payload], () => {
  const currentStatus = status.value;

  if (currentStatus === 'ready') {
    document.title = payload.value
      ? `${payload.value.title} · Shared with PrevueMD`
      : 'Shared file · PrevueMD';
    return;
  }

  const titles: Record<Exclude<ViewStatus, 'ready'>, string> = {
    loading: 'Opening shared file · PrevueMD',
    password: 'Password protected file · PrevueMD',
    expired: 'Expired shared file · PrevueMD',
    error: 'Shared file unavailable · PrevueMD',
  };
  document.title = titles[currentStatus];
});

async function initialise(): Promise<void> {
  try {
    tokenInfo.value = inspectShareToken(props.token);
  } catch (error) {
    fail(error);
    return;
  }

  if (tokenInfo.value.passwordProtected) {
    status.value = 'password';
    await nextTick();
    passwordInputRef.value?.focus();
    return;
  }

  await unlock();
}

async function unlock(): Promise<void> {
  if (isUnlocking.value) return;

  isUnlocking.value = true;
  passwordError.value = '';
  if (!isPasswordProtected.value) status.value = 'loading';

  try {
    const unlocked = await openShareToken(
      props.token,
      isPasswordProtected.value ? { password: password.value } : undefined
    );
    if (disposed) return;

    payload.value = unlocked;
    await renderMarkup(unlocked.markdown);
    if (disposed) return;

    status.value = 'ready';
    tokenInfo.value = inspectShareToken(props.token);
  } catch (error) {
    if (disposed) return;

    if (error instanceof ShareLinkError && error.code === 'expired') {
      payload.value = null;
      expiredAt.value = error.expiresAt ?? null;
      status.value = 'expired';
      return;
    }

    if (error instanceof ShareLinkError && error.code === 'incorrect-password') {
      status.value = 'password';
      passwordError.value = 'That password is incorrect. Try again.';
      password.value = '';
      await nextTick();
      passwordInputRef.value?.focus();
      return;
    }

    fail(error);
  } finally {
    if (!disposed) isUnlocking.value = false;
  }
}

async function renderMarkup(markdown: string): Promise<void> {
  parsedMarkup = await parseMarkdown(markdown);
  applySanitizedMarkup();
}

function applySanitizedMarkup(): void {
  const sanitized = sanitizeSharedMarkup(parsedMarkup, { allowRemoteImages: allowRemoteImages.value });
  markup.value = sanitized.markup;
  blockedRemoteImages.value = sanitized.blockedRemoteImages;
}

function fail(error: unknown): void {
  errorText.value = shareErrorMessage(error);
  status.value = 'error';
}

function handlePasswordSubmit(): void {
  if (isUnlocking.value) return;
  if (password.value.length === 0) {
    passwordError.value = 'Enter the password to unlock this file.';
    passwordInputRef.value?.focus();
    return;
  }

  void unlock();
}

async function handleCopyMarkdown(): Promise<void> {
  if (!payload.value) return;

  const copySucceeded = await copyToClipboard(payload.value.markdown);
  if (disposed || !copySucceeded) return;

  statusMessage.value = 'Markdown copied to clipboard.';
  if (statusTimeout !== null) clearTimeout(statusTimeout);
  statusTimeout = setTimeout(() => {
    if (!disposed) statusMessage.value = '';
  }, 2500);
}

function handleOpenInEditor(): void {
  if (!payload.value) return;
  emit('openInEditor', payload.value.markdown);
}

function loadRemoteImages(): void {
  allowRemoteImages.value = true;
  applySanitizedMarkup();
}

function handleAnchorClick(event: MouseEvent): void {
  const anchor = (event.target as HTMLElement).closest('a[href^="#"]');
  if (!anchor) return;

  event.preventDefault();

  const id = anchor.getAttribute('href')?.slice(1);
  if (!id) return;

  const target = Array.from(articleRef.value?.querySelectorAll<HTMLElement>('[id]') ?? [])
    .find((element) => element.id === id);
  target?.scrollIntoView({ behavior: 'instant', block: 'start' });
}

function applyShareMeta(): void {
  const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
  if (robots) {
    previousRobotsContent = robots.getAttribute('content');
    robots.setAttribute('content', 'noindex, nofollow');
  }
  document.title = 'Opening shared file · PrevueMD';
}

function restoreDocumentMeta(): void {
  const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
  if (robots && previousRobotsContent !== null) {
    robots.setAttribute('content', previousRobotsContent);
  }
  document.title = previousTitle;
}

onMounted(() => {
  applyShareMeta();
  void initialise();
});

onBeforeUnmount(() => {
  disposed = true;
  if (statusTimeout !== null) clearTimeout(statusTimeout);
  restoreDocumentMeta();
});
</script>

<template>
  <header class="header-footer flex-wrap gap-2 border-b-2">
    <div class="flex flex-wrap items-center gap-2 sm:gap-3">
      <h1 class="motion-preset-rebound-right font-sans text-lg font-bold text-neutral-700 dark:text-neutral-200 sm:text-xl md:text-2xl">
        <a href="/"
           class="hover:motion-preset-confetti">
          Prevue<span class="text-[--vue-color-primary]">MD</span>
        </a>
      </h1>
      <span class="inline-flex items-center gap-1.5 rounded-full bg-neutral-200/80 px-2.5 py-1
                   font-sans text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
        <span class="inline-flex"
              aria-hidden="true"
              v-html="shareIcon" />
        Shared file
      </span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <IconButton @click="store.toggleTheme"
                  :icon="store.getTheme === 'dark' ? 'sun' : 'moon'"
                  :label="store.getTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'"
                  :tooltip="store.getTheme === 'dark' ? 'Light Mode' : 'Dark Mode'"
                  variant="primary"
                  size="md" />
      <template v-if="status === 'ready'">
        <button type="button"
                class="inline-flex items-center gap-2 rounded-md border border-neutral-300 px-3 py-2
                       font-sans text-xs font-semibold text-neutral-700 transition-colors
                       hover:bg-neutral-200 sm:text-sm dark:border-neutral-600 dark:text-neutral-200
                       dark:hover:bg-neutral-800"
                @click="handleCopyMarkdown">
          <span aria-hidden="true"
                v-html="IconLibrary('clipboard', 'sm', 'secondary', 'default')" />
          <span class="hidden sm:inline">Copy markdown</span>
          <span class="sr-only sm:hidden">Copy markdown</span>
        </button>
        <button type="button"
                class="inline-flex items-center gap-2 rounded-md bg-neutral-700 px-3 py-2
                       font-sans text-xs font-semibold text-neutral-100 transition-colors
                       hover:bg-neutral-600 sm:text-sm dark:bg-neutral-200 dark:text-neutral-800
                       dark:hover:bg-neutral-300"
                @click="handleOpenInEditor">
          <span aria-hidden="true"
                v-html="IconLibrary('pencil', 'sm', 'primary', 'default')" />
          <span class="hidden sm:inline">Open in editor</span>
          <span class="sr-only sm:hidden">Open in editor</span>
        </button>
      </template>
    </div>
  </header>

  <main class="mx-4 my-4 flex min-h-0 flex-1 flex-col overflow-auto sm:mx-8 sm:my-6 lg:mx-32 lg:my-10">
    <p class="sr-only"
       role="status">{{ statusMessage }}</p>

    <div v-if="status === 'loading'"
         class="flex flex-1 flex-col items-center justify-center gap-4"
         role="status">
      <span class="inline-block h-8 w-8 animate-spin rounded-full border-2 border-neutral-400/50 border-t-[--vue-color-primary]" />
      <p class="font-sans text-sm text-neutral-500 dark:text-neutral-400">
        Decrypting shared file…
      </p>
    </div>

    <div v-else-if="status === 'password'"
         class="flex flex-1 items-center justify-center">
      <section class="w-full max-w-md rounded-lg border-2 border-neutral-400/20 bg-neutral-50 p-5
                      shadow-md motion-preset-slide-up-sm dark:border-neutral-500/20
                      dark:bg-neutral-900 sm:p-6">
        <span class="inline-flex rounded-md bg-neutral-200 p-2 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
              aria-hidden="true"
              v-html="lockIcon" />
        <h2 class="mt-3 font-sans text-xl font-semibold text-neutral-800 dark:text-neutral-100">
          Password required
        </h2>
        <p class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          The sender protected this file. Enter the password they shared with you to decrypt it.
        </p>

        <form class="mt-4 grid gap-3"
              @submit.prevent="handlePasswordSubmit">
          <div class="grid gap-1.5">
            <label for="shared-file-password"
                   class="font-sans text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Password
            </label>
            <div class="flex items-center gap-2">
              <input id="shared-file-password"
                     ref="passwordInputRef"
                     v-model="password"
                     :type="showPassword ? 'text' : 'password'"
                     autocomplete="current-password"
                     :aria-invalid="passwordError.length > 0"
                     :aria-describedby="passwordError ? 'shared-file-password-error' : undefined"
                     class="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-2
                            font-sans text-sm text-neutral-800
                            dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200" />
              <IconButton @click="showPassword = !showPassword"
                          :icon="showPassword ? 'eye-closed' : 'eye'"
                          :label="showPassword ? 'Hide password' : 'Show password'"
                          :tooltip="showPassword ? 'Hide password' : 'Show password'"
                          variant="secondary"
                          size="sm"
                          class="mb-0 mr-0 h-9 w-9 justify-center" />
            </div>
          </div>

          <p v-if="passwordError"
             id="shared-file-password-error"
             role="alert"
             class="text-xs font-medium text-red-600 dark:text-red-400">
            {{ passwordError }}
          </p>

          <button type="submit"
                  :disabled="isUnlocking"
                  class="inline-flex w-full items-center justify-center rounded-md bg-neutral-700 px-3 py-2
                         font-sans text-sm font-semibold text-neutral-100 transition-colors
                         hover:bg-neutral-600 disabled:cursor-not-allowed disabled:opacity-60
                         dark:bg-neutral-200 dark:text-neutral-800 dark:hover:bg-neutral-300">
            {{ isUnlocking ? 'Unlocking…' : 'Unlock file' }}
          </button>
        </form>

        <p class="mt-4 text-xs text-neutral-500 dark:text-neutral-400">
          Tip: passwords are never stored, so only the sender can give you a new one.
        </p>
      </section>
    </div>

    <div v-else-if="status === 'expired'"
         class="flex flex-1 items-center justify-center">
      <section class="w-full max-w-md rounded-lg border-2 border-neutral-400/20 bg-neutral-50 p-5
                      shadow-md motion-preset-slide-up-sm dark:border-neutral-500/20
                      dark:bg-neutral-900 sm:p-6">
        <span class="inline-flex rounded-md bg-amber-100 p-2 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
              aria-hidden="true"
              v-html="clockIcon" />
        <h2 class="mt-3 font-sans text-xl font-semibold text-neutral-800 dark:text-neutral-100">
          This share link has expired
        </h2>
        <p class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          The sender set this link to expire
          <template v-if="expiredDateLabel"> on {{ expiredDateLabel }}</template>.
          Ask them for a fresh link.
        </p>
        <a href="/"
           class="mt-4 inline-flex items-center rounded-md bg-neutral-700 px-3 py-2 font-sans text-sm
                  font-semibold text-neutral-100 transition-colors hover:bg-neutral-600
                  dark:bg-neutral-200 dark:text-neutral-800 dark:hover:bg-neutral-300">
          Create your own file
        </a>
      </section>
    </div>

    <div v-else-if="status === 'error'"
         class="flex flex-1 items-center justify-center">
      <section class="w-full max-w-md rounded-lg border-2 border-neutral-400/20 bg-neutral-50 p-5
                      shadow-md motion-preset-slide-up-sm dark:border-neutral-500/20
                      dark:bg-neutral-900 sm:p-6">
        <span class="inline-flex rounded-md bg-red-100 p-2 text-red-700 dark:bg-red-500/15 dark:text-red-300"
              aria-hidden="true"
              v-html="dangerIcon" />
        <h2 class="mt-3 font-sans text-xl font-semibold text-neutral-800 dark:text-neutral-100">
          This link can't be opened
        </h2>
        <p role="alert"
           class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          {{ errorText }}
        </p>
        <a href="/"
           class="mt-4 inline-flex items-center rounded-md bg-neutral-700 px-3 py-2 font-sans text-sm
                  font-semibold text-neutral-100 transition-colors hover:bg-neutral-600
                  dark:bg-neutral-200 dark:text-neutral-800 dark:hover:bg-neutral-300">
          Create your own file
        </a>
      </section>
    </div>

    <section v-else-if="status === 'ready' && payload"
             class="mx-auto flex w-full max-w-4xl flex-col gap-3 motion-preset-slide-up-sm">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1.5 rounded-full bg-neutral-200/80 px-2.5 py-1
                     font-sans text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
              :title="expiryTitle">
          <span aria-hidden="true"
                v-html="clockIcon" />
          {{ expiryLabel }}
        </span>
        <span v-if="isPasswordProtected"
              class="inline-flex items-center gap-1.5 rounded-full bg-neutral-200/80 px-2.5 py-1
                     font-sans text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
          <span aria-hidden="true"
                v-html="shieldIcon" />
          Password protected
        </span>
      </div>

      <div v-if="blockedRemoteImages > 0"
           role="status"
           class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300
                  bg-amber-50 px-3 py-2 text-xs text-amber-800
                  dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
        <span class="inline-flex items-center gap-2">
          <span aria-hidden="true"
                v-html="imageIcon" />
          {{ blockedRemoteImages }} remote
          {{ blockedRemoteImages === 1 ? 'image was' : 'images were' }} blocked to protect your privacy.
        </span>
        <button type="button"
                class="rounded border border-amber-400 px-2 py-1 font-sans font-semibold
                       transition-colors hover:bg-amber-100 dark:border-amber-400/50 dark:hover:bg-amber-500/15"
                @click="loadRemoteImages">
          Load remote images
        </button>
      </div>

      <article ref="articleRef"
               class="rounded-lg border-2 border-neutral-400/20 bg-neutral-50 p-4 shadow-md
                      dark:border-neutral-500/10 dark:bg-neutral-900 sm:p-8"
               @click="handleAnchorClick">
        <div v-if="hasContent"
             class="prose-markdown w-full break-words"
             v-html="markup" />
        <p v-else
           class="font-sans text-sm text-neutral-500 dark:text-neutral-400">
          This file is empty.
        </p>
      </article>
    </section>
  </main>

  <footer class="header-footer flex-wrap gap-2 border-t-2">
    <p class="inline-flex items-center gap-2 font-sans text-xs text-neutral-500 dark:text-neutral-400">
      <span aria-hidden="true"
            v-html="shieldIcon" />
      Decrypted in your browser. Nothing is stored on a server.
    </p>
    <a href="/"
       class="font-sans text-sm text-neutral-500 transition-colors hover:text-neutral-600
              dark:text-neutral-400 dark:hover:text-neutral-600">
      Create your own file
    </a>
  </footer>
</template>
