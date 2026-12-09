<script setup lang="ts">
import { useStore } from '@/store';
import { copyToClipboard, createFocusTrap } from '@/utils/lib';
import {
  buildShareUrl,
  createShareToken,
  formatShareExpiry,
  SHARE_EXPIRY_OPTIONS,
  shareErrorMessage,
  shareExpiryToTimestamp,
  type ShareExpiryOption,
} from '@/utils/share';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import IconButton from './IconButton.vue';

const MIN_PASSWORD_LENGTH = 8;
const AUTO_UPDATE_DELAY = 400;
const LONG_LINK_WARNING_LENGTH = 8000;
const EXTREME_LINK_WARNING_LENGTH = 32000;

const store = useStore();
const emit = defineEmits<{ close: []; }>();

const modalRef = ref<HTMLDivElement | null>(null);
const expiry = ref<ShareExpiryOption>('7d');
const passwordEnabled = ref(false);
const password = ref('');
const confirmPassword = ref('');
const showPassword = ref(false);
const link = ref<string | null>(null);
const linkExpiresAt = ref<number | null>(null);
const linkPasswordProtected = ref(false);
const linkLength = ref(0);
const isGenerating = ref(false);
const errorMessage = ref('');
const statusMessage = ref('');
const copied = ref(false);

const generatedExpiry = ref<ShareExpiryOption>('7d');
const generatedPasswordEnabled = ref(false);
const generatedPassword = ref<string | null>(null);
const generatedMarkdown = ref<string | null>(null);

let activeTrap: ReturnType<typeof createFocusTrap> | null = null;
let previousActiveElement: HTMLElement | null = null;
let statusTimeout: ReturnType<typeof setTimeout> | null = null;
let autoUpdateTimeout: ReturnType<typeof setTimeout> | null = null;
let disposed = false;

const markdown = computed<string>(() => store.getMarkdown ?? '');
const hasMarkdown = computed(() => markdown.value.trim().length > 0);
const passwordValid = computed(() => !passwordEnabled.value
  || (password.value.length >= MIN_PASSWORD_LENGTH && password.value === confirmPassword.value));
const passwordError = computed(() => {
  if (!passwordEnabled.value || password.value.length === 0) return '';
  if (password.value.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (confirmPassword.value.length > 0 && password.value !== confirmPassword.value) return 'Passwords do not match.';
  return '';
});
const isStale = computed(() => link.value !== null && (
  expiry.value !== generatedExpiry.value
  || passwordEnabled.value !== generatedPasswordEnabled.value
  || (passwordEnabled.value && password.value !== generatedPassword.value)
  || markdown.value !== generatedMarkdown.value
));
function isLinkExpired(now: number = Date.now()): boolean {
  return linkExpiresAt.value !== null && now >= linkExpiresAt.value;
}
const staleMessage = computed(() => {
  if (!isStale.value) return '';
  return passwordValid.value
    ? 'Updating link…'
    : 'Finish the password to update the link';
});
const canGenerate = computed(() => hasMarkdown.value && passwordValid.value && !isGenerating.value);
const actionLabel = computed(() => (isGenerating.value ? 'Encrypting link…' : 'Create secure link'));
const expiryHint = computed(() => {
  const timestamp = shareExpiryToTimestamp(expiry.value);
  if (timestamp === null) return 'This link never expires. Anyone with it can read the file forever.';

  return `The link stops working after ${new Date(timestamp).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })}.`;
});
const linkLengthWarning = computed(() => {
  if (link.value === null) return '';
  if (linkLength.value > EXTREME_LINK_WARNING_LENGTH) {
    return 'This link is extremely long and may be truncated by some apps. Consider shortening the file.';
  }
  if (linkLength.value > LONG_LINK_WARNING_LENGTH) {
    return 'This link is long and may be truncated by chat apps or email clients.';
  }
  return '';
});
const linkSummary = computed(() => {
  if (link.value === null) return '';
  const count = `${linkLength.value.toLocaleString()} characters`;
  const expiryLabel = formatShareExpiry(linkExpiresAt.value);
  const passwordLabel = linkPasswordProtected.value ? 'Password protected' : '';
  return [count, expiryLabel, passwordLabel].filter(Boolean).join(' · ');
});

function handleAction(): void {
  if (!canGenerate.value) return;
  void generateLink();
}

function clearAutoUpdate(): void {
  if (autoUpdateTimeout === null) return;

  clearTimeout(autoUpdateTimeout);
  autoUpdateTimeout = null;
}

function scheduleAutoUpdate(): void {
  if (disposed) return;

  clearAutoUpdate();
  if (!hasMarkdown.value || !passwordValid.value) return;
  if (link.value !== null && !isStale.value) return;

  autoUpdateTimeout = setTimeout(() => {
    autoUpdateTimeout = null;
    if (disposed || isGenerating.value || !hasMarkdown.value || !passwordValid.value) return;
    if (link.value !== null && !isStale.value) return;

    void generateLink();
  }, AUTO_UPDATE_DELAY);
}

async function generateLink(): Promise<boolean> {
  if (!hasMarkdown.value) {
    errorMessage.value = 'Write something before creating a share link.';
    return false;
  }
  if (!passwordValid.value) {
    errorMessage.value = 'Set and confirm a valid password before creating the link.';
    return false;
  }

  const generationExpiry = expiry.value;
  const generationPasswordEnabled = passwordEnabled.value;
  const generationPassword = password.value;
  const generationMarkdown = markdown.value;

  isGenerating.value = true;
  errorMessage.value = '';
  statusMessage.value = '';

  try {
    const expiresAt = shareExpiryToTimestamp(generationExpiry);
    const created = await createShareToken({
      markdown: generationMarkdown,
      expiresAt,
      password: generationPasswordEnabled ? generationPassword : undefined,
    });
    if (disposed) return false;

    const url = buildShareUrl(created.token);
    link.value = url;
    linkExpiresAt.value = created.expiresAt;
    linkPasswordProtected.value = created.passwordProtected;
    linkLength.value = url.length;
    generatedExpiry.value = generationExpiry;
    generatedPasswordEnabled.value = generationPasswordEnabled;
    generatedPassword.value = generationPasswordEnabled ? generationPassword : null;
    generatedMarkdown.value = generationMarkdown;
    if (statusTimeout !== null) {
      clearTimeout(statusTimeout);
      statusTimeout = null;
    }
    copied.value = false;
    statusMessage.value = created.passwordProtected
      ? 'Password-protected share link ready.'
      : 'Share link ready.';
    return true;
  } catch (error) {
    if (disposed) return false;

    link.value = null;
    errorMessage.value = shareErrorMessage(error);
    return false;
  } finally {
    if (!disposed) {
      isGenerating.value = false;

      if (link.value !== null && isStale.value) scheduleAutoUpdate();
    }
  }
}

async function handleCopy(): Promise<void> {
  if (isGenerating.value || !passwordValid.value) return;
  if (link.value === null || isStale.value) {
    const generated = await generateLink();
    if (!generated || link.value === null) return;
    if (!passwordValid.value || isStale.value) {
      statusMessage.value = 'Link settings changed while generating. Generate the link again before copying.';
      return;
    }
  }

  if (isLinkExpired()) {
    const renewed = await generateLink();
    if (!renewed || link.value === null || !passwordValid.value || isStale.value || isLinkExpired()) return;
  }

  const copySucceeded = await copyToClipboard(link.value);
  if (disposed || !copySucceeded) return;

  copied.value = true;
  statusMessage.value = 'Share link copied to clipboard.';
  if (statusTimeout !== null) clearTimeout(statusTimeout);
  statusTimeout = setTimeout(() => {
    if (disposed) return;
    copied.value = false;
    statusMessage.value = '';
  }, 2500);
}

function handleClose(): void {
  emit('close');
}

watch([expiry, passwordEnabled, password, confirmPassword, markdown], scheduleAutoUpdate);

onMounted(() => {
  previousActiveElement = document.activeElement as HTMLElement | null;

  document.getElementById('app')?.setAttribute('inert', '');
  document.body.style.overflow = 'hidden';

  const closeButton = modalRef.value?.querySelector<HTMLElement>('button[aria-label="Close share dialog"]');
  activeTrap = createFocusTrap(modalRef.value!, {
    onEscape: handleClose,
    initialFocus: closeButton ?? undefined,
  });
  activeTrap.activate();

  if (hasMarkdown.value) void generateLink();
});

onBeforeUnmount(() => {
  disposed = true;
  clearAutoUpdate();
  if (statusTimeout !== null) clearTimeout(statusTimeout);
  activeTrap?.deactivate();
  activeTrap = null;
  document.body.style.overflow = '';
  document.getElementById('app')?.removeAttribute('inert');
  previousActiveElement?.focus();
});
</script>

<template>
  <Teleport to="body">
    <div ref="modalRef"
         role="dialog"
         aria-modal="true"
         aria-labelledby="share-modal-title"
         aria-describedby="share-modal-description"
         tabindex="-1"
         class="prevuemd-modal fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6
                bg-neutral-500/40 dark:bg-neutral-950/60 backdrop-blur-md
                motion-preset-focus motion-duration-500"
         @click.self="handleClose">
      <div class="w-full max-w-xl max-h-[92dvh] overflow-y-auto rounded-lg border-2
                  border-neutral-400/20 dark:border-neutral-500/20
                  bg-neutral-50 dark:bg-neutral-900 p-4 sm:p-6 shadow-xl motion-preset-expand">
        <div class="flex items-start justify-between gap-4">
          <div>
            <h2 id="share-modal-title"
                class="font-sans text-lg font-semibold text-neutral-800 dark:text-neutral-100 sm:text-xl">
              Share securely
            </h2>
            <p id="share-modal-description"
               class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              Encrypted with AES-256-GCM, expiry time enforced.
            </p>
          </div>
          <IconButton @click="handleClose"
                      icon="x"
                      label="Close share dialog"
                      :animate-icon="false"
                      variant="secondary"
                      size="lg"
                      class="mb-0 mr-0" />
        </div>

        <div class="mt-5 grid gap-4">
          <div class="grid gap-1.5">
            <label for="share-expiry"
                   class="font-sans text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Link expires
            </label>
            <select id="share-expiry"
                    v-model="expiry"
                    aria-describedby="share-expiry-hint"
                    class="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-2
                           font-sans text-sm text-neutral-800
                           dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200">
              <option v-for="option in SHARE_EXPIRY_OPTIONS"
                      :key="option.value"
                      :value="option.value">
                {{ option.label }}
              </option>
            </select>
            <p id="share-expiry-hint"
               class="text-xs text-neutral-500 dark:text-neutral-400">
              {{ expiryHint }}
            </p>
          </div>

          <div class="rounded-md border border-neutral-300/80 p-3 dark:border-neutral-600/60">
            <label class="flex cursor-pointer items-start gap-2">
              <input v-model="passwordEnabled"
                     type="checkbox"
                     aria-describedby="share-password-hint"
                     class="mt-1 h-4 w-4 rounded border-neutral-400 text-neutral-700
                            focus-visible:outline focus-visible:outline-2 focus-visible:outline-[--vue-color-primary]
                            dark:border-neutral-500 dark:bg-neutral-800" />
              <span class="flex flex-col">
                <span class="font-sans text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  Require a password
                </span>
                <span id="share-password-hint"
                      class="text-xs text-neutral-500 dark:text-neutral-400">
                  Recipients must enter this password before the file is decrypted.
                </span>
              </span>
            </label>

            <div v-if="passwordEnabled"
                 class="mt-3 grid gap-3">
              <div class="grid gap-1.5">
                <label for="share-password"
                       class="font-sans text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  Password
                </label>
                <div class="flex items-center gap-2">
                  <input id="share-password"
                         v-model="password"
                         :type="showPassword ? 'text' : 'password'"
                         autocomplete="new-password"
                         :aria-invalid="passwordError.length > 0"
                         :aria-describedby="passwordError
                           ? 'share-password-requirements share-password-error'
                           : 'share-password-requirements'"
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
                <p id="share-password-requirements"
                   class="text-xs text-neutral-500 dark:text-neutral-400">
                  At least {{ MIN_PASSWORD_LENGTH }} characters. There is no way to recover it.
                </p>
              </div>

              <div class="grid gap-1.5">
                <label for="share-password-confirm"
                       class="font-sans text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  Confirm password
                </label>
                <input id="share-password-confirm"
                       v-model="confirmPassword"
                       :type="showPassword ? 'text' : 'password'"
                       autocomplete="new-password"
                       :aria-invalid="passwordError.length > 0"
                       :aria-describedby="passwordError ? 'share-password-error' : undefined"
                       class="w-full rounded-md border border-neutral-300 bg-white px-2.5 py-2
                              font-sans text-sm text-neutral-800
                              dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200" />
              </div>

              <p v-if="passwordError"
                 id="share-password-error"
                 role="alert"
                 class="text-xs font-medium text-red-600 dark:text-red-400">
                {{ passwordError }}
              </p>
            </div>
          </div>
        </div>

        <p v-if="errorMessage"
           role="alert"
           class="mt-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700
                  dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
          {{ errorMessage }}
        </p>

        <button v-if="link === null"
                type="button"
                :disabled="!canGenerate"
                :class="[
                  'mt-5 w-full rounded-md px-3 py-2 font-sans text-sm font-semibold transition-colors duration-200',
                  'bg-neutral-700 text-neutral-100 hover:bg-neutral-600',
                  'disabled:cursor-not-allowed disabled:opacity-60',
                  'dark:bg-neutral-200 dark:text-neutral-800 dark:hover:bg-neutral-300',
                ]"
                @click="handleAction">
          {{ actionLabel }}
        </button>

        <div v-if="link"
             class="mt-4 grid gap-2">
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <label for="share-link"
                   class="font-sans text-sm font-medium text-neutral-700 dark:text-neutral-300">
              Share link
            </label>
            <span v-if="isStale"
                  role="status"
                  class="text-xs font-medium text-amber-700 dark:text-amber-300">
              {{ staleMessage }}
            </span>
          </div>

          <div class="flex flex-col gap-2 sm:flex-row">
            <input id="share-link"
                   :value="link"
                   readonly
                   :aria-describedby="linkLengthWarning
                     ? 'share-link-summary share-link-warning'
                     : 'share-link-summary'"
                   class="w-full flex-1 rounded-md border border-neutral-300 bg-white px-2.5 py-2
                          font-mono text-xs text-neutral-700
                          dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                   @focus="($event.target as HTMLInputElement).select()" />
            <div class="flex gap-2">
              <button type="button"
                      :disabled="isGenerating || !passwordValid || (isStale && !canGenerate)"
                      class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-neutral-400
                             px-3 py-2 font-sans text-sm font-medium text-neutral-800 transition-colors
                             hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-60
                             sm:flex-none dark:border-neutral-500 dark:text-neutral-200 dark:hover:bg-neutral-800"
                      @click="handleCopy">
                {{ copied ? 'Copied!' : 'Copy link' }}
              </button>
              <a :href="link"
                 target="_blank"
                 rel="noopener noreferrer"
                 class="inline-flex items-center justify-center rounded-md border border-neutral-400 px-3 py-2
                        font-sans text-sm font-medium text-neutral-800 transition-colors
                        hover:bg-neutral-200 dark:border-neutral-500 dark:text-neutral-200
                        dark:hover:bg-neutral-800">
                Open
              </a>
            </div>
          </div>

          <p id="share-link-summary"
             class="text-xs text-neutral-500 dark:text-neutral-400">
            {{ linkSummary }}
          </p>
          <p v-if="linkLengthWarning"
             id="share-link-warning"
             role="status"
             class="text-xs font-medium text-amber-700 dark:text-amber-300">
            {{ linkLengthWarning }}
          </p>
        </div>

        <span role="status"
              class="sr-only">{{ statusMessage }}</span>
      </div>
    </div>
  </Teleport>
</template>
