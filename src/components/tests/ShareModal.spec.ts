import { useStore } from '@/store';
import { copyToClipboard } from '@/utils/lib';
import { VueWrapper, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ShareModal from '../ShareModal.vue';

vi.mock('@/utils/lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/lib')>();
  return { ...actual, copyToClipboard: vi.fn() };
});

function mountModal(markdown = '# Share me\n\nHello world'): VueWrapper {
  const pinia = createPinia();
  setActivePinia(pinia);
  useStore().$patch({ markdown });

  document.body.innerHTML = '<div id="app"></div>';
  return mount(ShareModal, {
    attachTo: document.body,
    global: { plugins: [pinia] },
  });
}

async function waitForGeneratedLink(): Promise<HTMLInputElement> {
  let input: HTMLInputElement | null = null;

  await vi.waitFor(() => {
    input = document.body.querySelector<HTMLInputElement>('#share-link');
    expect(input?.value).toContain('#/share/');
  }, { timeout: 5000 });

  return input!;
}

function findButtonByText(text: string): HTMLButtonElement | undefined {
  return Array.from(document.body.querySelectorAll('button'))
    .find((button) => button.textContent?.includes(text));
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('ShareModal', { timeout: 15_000 }, () => {
  let wrapper: VueWrapper | null = null;

  beforeEach(() => {
    vi.mocked(copyToClipboard).mockResolvedValue(true);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = '';
  });

  it('renders an accessible dialog and generates a link automatically', async () => {
    wrapper = mountModal();

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.getAttribute('aria-labelledby')).toBe('share-modal-title');

    const description = document.getElementById('share-modal-description')?.textContent?.trim() ?? '';
    expect(description).toBe('Encrypted with AES-256-GCM, expiry time enforced.');
    expect(description).not.toContain('server');
    expect(document.body.textContent).not.toContain('How this link stays secure');

    const input = await waitForGeneratedLink();
    expect(input.value).toMatch(/^http.+#\/share\/[A-Za-z0-9_-]+$/);
    expect(document.body.textContent).toContain('characters');
    expect(input.getAttribute('aria-describedby')).toBe('share-link-summary');
    expect(findButtonByText('Create secure link')).toBeUndefined();
    expect(findButtonByText('Update link')).toBeUndefined();
  });

  it('focuses the close button and closes with Escape', async () => {
    wrapper = mountModal();

    const closeButton = document.body.querySelector<HTMLButtonElement>('button[aria-label="Close share dialog"]');
    expect(closeButton).toBeTruthy();
    await vi.waitFor(() => expect(document.activeElement).toBe(closeButton));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();

    expect(wrapper.emitted('close')).toBeTruthy();
  });

  it('does not render a clipped tooltip or hover animation on the close button', async () => {
    wrapper = mountModal();

    const closeButton = document.body.querySelector<HTMLButtonElement>('button[aria-label="Close share dialog"]');
    await vi.waitFor(() => expect(document.activeElement).toBe(closeButton));

    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    const closeIcon = closeButton?.querySelector<HTMLElement>('div[alt]');
    expect(closeIcon?.className).not.toContain('motion-preset-shake');
  });

  it('auto-updates the link when the expiry changes', async () => {
    wrapper = mountModal();
    const input = await waitForGeneratedLink();
    const originalLink = input.value;

    const expiry = document.body.querySelector<HTMLSelectElement>('#share-expiry')!;
    expiry.value = '1h';
    expiry.dispatchEvent(new Event('change'));
    await flushPromises();

    expect(expiry.value).toBe('1h');

    await vi.waitFor(() => {
      const updatedInput = document.body.querySelector<HTMLInputElement>('#share-link')!;
      expect(updatedInput.value).not.toBe(originalLink);
      expect(document.body.textContent).not.toContain('Updating link…');
    }, { timeout: 10000 });
  });

  it('copies the generated link and announces it', async () => {
    wrapper = mountModal();
    const input = await waitForGeneratedLink();

    const copyButton = Array.from(document.body.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Copy link'));
    expect(copyButton).toBeTruthy();

    copyButton!.click();
    await flushPromises();

    expect(copyToClipboard).toHaveBeenCalledWith(input.value);
    expect(document.body.textContent).toContain('Share link copied to clipboard.');
  });

  it('resets the copied state when the link is replaced', async () => {
    wrapper = mountModal();
    const input = await waitForGeneratedLink();
    const originalLink = input.value;

    findButtonByText('Copy link')!.click();
    await vi.waitFor(() => expect(findButtonByText('Copied!')).toBeTruthy(), { timeout: 5000 });
    expect(copyToClipboard).toHaveBeenCalledWith(input.value);

    const expiry = document.body.querySelector<HTMLSelectElement>('#share-expiry')!;
    expiry.value = '1h';
    expiry.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      const updatedInput = document.body.querySelector<HTMLInputElement>('#share-link')!;
      expect(updatedInput.value).not.toBe(originalLink);
      expect(findButtonByText('Copy link')).toBeTruthy();
      expect(findButtonByText('Copied!')).toBeUndefined();
    }, { timeout: 10000 });
  });

  it('renews an expired link before copying it', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const expiry = document.body.querySelector<HTMLSelectElement>('#share-expiry')!;
    expiry.value = '1h';
    expiry.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      const updatedInput = document.body.querySelector<HTMLInputElement>('#share-link')!;
      expect(updatedInput.value).toContain('#/share/');
      expect(document.body.textContent).toContain('Expires in 60 minutes');
    }, { timeout: 10000 });

    const expiredLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 2 * 60 * 60 * 1000);

    try {
      findButtonByText('Copy link')!.click();
      await new Promise((resolve) => setTimeout(resolve, 800));

      expect(copyToClipboard).toHaveBeenCalled();
      const copiedLink = vi.mocked(copyToClipboard).mock.calls.at(-1)?.[0];
      expect(copiedLink).not.toBe(expiredLink);
      expect(document.body.querySelector<HTMLInputElement>('#share-link')!.value).toBe(copiedLink);
    } finally {
      clock.mockRestore();
    }
  });

  it('regenerates a stale link before copying it', async () => {
    wrapper = mountModal();
    const input = await waitForGeneratedLink();
    const originalLink = input.value;

    const expiry = document.body.querySelector<HTMLSelectElement>('#share-expiry')!;
    expiry.value = '1h';
    expiry.dispatchEvent(new Event('change'));
    await flushPromises();

    const copyButton = findButtonByText('Copy link');
    copyButton!.click();

    await vi.waitFor(() => {
      expect(copyToClipboard).toHaveBeenCalled();
      const copiedLink = vi.mocked(copyToClipboard).mock.calls.at(-1)?.[0];
      expect(copiedLink).toContain('#/share/');
      expect(copiedLink).not.toBe(originalLink);
    }, { timeout: 5000 });
  });

  it('generates a password-protected link and reports the summary', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const passwordCheckbox = document.body.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    passwordCheckbox.checked = true;
    passwordCheckbox.dispatchEvent(new Event('change'));
    await flushPromises();

    const passwordInput = document.body.querySelector<HTMLInputElement>('#share-password')!;
    const confirmInput = document.body.querySelector<HTMLInputElement>('#share-password-confirm')!;
    passwordInput.value = 'long enough password';
    passwordInput.dispatchEvent(new Event('input'));
    confirmInput.value = 'long enough password';
    confirmInput.dispatchEvent(new Event('input'));
    await flushPromises();

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Password protected');
      const link = document.body.querySelector<HTMLInputElement>('#share-link')!;
      expect(link.value).toContain('#/share/');
    }, { timeout: 10000 });

    const protectedLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
    passwordCheckbox.checked = false;
    passwordCheckbox.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      const unprotectedLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
      expect(unprotectedLink).not.toBe(protectedLink);
      expect(document.body.textContent).not.toContain('Password protected');
    }, { timeout: 10000 });
  });

  it('disables link creation for empty content', async () => {
    wrapper = mountModal('   ');

    await flushPromises();

    const actionButton = Array.from(document.body.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Create secure link'));
    expect(actionButton?.disabled).toBe(true);
    expect(document.body.querySelector('#share-link')).toBeNull();
  });

  it('requires a long and matching password before generating a protected link', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const passwordCheckbox = document.body.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    passwordCheckbox.checked = true;
    passwordCheckbox.dispatchEvent(new Event('change'));
    await flushPromises();

    const passwordInput = document.body.querySelector<HTMLInputElement>('#share-password')!;
    const confirmInput = document.body.querySelector<HTMLInputElement>('#share-password-confirm')!;
    const setInputValue = (input: HTMLInputElement, value: string): void => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    setInputValue(passwordInput, 'short');
    setInputValue(confirmInput, 'short');
    await flushPromises();

    expect(document.body.textContent).toContain('Use at least 8 characters.');
    expect(document.body.textContent).toContain('Finish the password to update the link');
    expect(findButtonByText('Copy link')?.disabled).toBe(true);

    setInputValue(passwordInput, 'long enough password');
    setInputValue(confirmInput, 'long enough password');
    await flushPromises();

    expect(document.body.textContent).not.toContain('Use at least 8 characters.');
    expect(findButtonByText('Copy link')?.disabled).toBe(false);

    setInputValue(confirmInput, 'a different password');
    await flushPromises();

    expect(document.body.textContent).toContain('Passwords do not match.');
    expect(findButtonByText('Copy link')?.disabled).toBe(true);
  });

  it('auto-updates a protected link when the password changes', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const passwordCheckbox = document.body.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    passwordCheckbox.checked = true;
    passwordCheckbox.dispatchEvent(new Event('change'));
    await flushPromises();

    const passwordInput = document.body.querySelector<HTMLInputElement>('#share-password')!;
    const confirmInput = document.body.querySelector<HTMLInputElement>('#share-password-confirm')!;
    setInputValue(passwordInput, 'first secret 1');
    setInputValue(confirmInput, 'first secret 1');

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Password protected');
    }, { timeout: 10000 });

    const protectedLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;

    setInputValue(passwordInput, 'second secret 2');
    setInputValue(confirmInput, 'second secret 2');
    await flushPromises();

    await vi.waitFor(() => {
      const regeneratedLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
      expect(regeneratedLink).not.toBe(protectedLink);
      expect(document.body.textContent).toContain('Password protected');
      expect(document.body.textContent).not.toContain('Updating link…');
    }, { timeout: 10000 });
  });

  it('disables Copy when only the confirmation changes on a protected link', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const passwordCheckbox = document.body.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    passwordCheckbox.checked = true;
    passwordCheckbox.dispatchEvent(new Event('change'));
    await flushPromises();

    const passwordInput = document.body.querySelector<HTMLInputElement>('#share-password')!;
    const confirmInput = document.body.querySelector<HTMLInputElement>('#share-password-confirm')!;
    setInputValue(passwordInput, 'stable password');
    setInputValue(confirmInput, 'stable password');

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Password protected');
    }, { timeout: 10000 });

    const protectedLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
    setInputValue(confirmInput, 'a different password');
    await flushPromises();

    expect(document.body.textContent).toContain('Passwords do not match.');
    expect(findButtonByText('Copy link')?.disabled).toBe(true);
    expect(document.body.querySelector<HTMLInputElement>('#share-link')!.value).toBe(protectedLink);
  });

  it('does not copy a link whose settings changed while regenerating', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const expiry = document.body.querySelector<HTMLSelectElement>('#share-expiry')!;
    expiry.value = '1h';
    expiry.dispatchEvent(new Event('change'));
    await flushPromises();

    findButtonByText('Copy link')!.click();

    expiry.value = '30d';
    expiry.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      expect(findButtonByText('Copy link')?.disabled).toBe(false);
    }, { timeout: 10000 });
    await flushPromises();

    expect(copyToClipboard).not.toHaveBeenCalled();
  });

  it('does not copy when password validation fails while regenerating', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const passwordCheckbox = document.body.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    passwordCheckbox.checked = true;
    passwordCheckbox.dispatchEvent(new Event('change'));
    await flushPromises();

    const passwordInput = document.body.querySelector<HTMLInputElement>('#share-password')!;
    const confirmInput = document.body.querySelector<HTMLInputElement>('#share-password-confirm')!;
    setInputValue(passwordInput, 'stable password');
    setInputValue(confirmInput, 'stable password');

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Password protected');
    }, { timeout: 10000 });

    const protectedLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
    const expiry = document.body.querySelector<HTMLSelectElement>('#share-expiry')!;
    expiry.value = '1h';
    expiry.dispatchEvent(new Event('change'));
    await flushPromises();

    findButtonByText('Copy link')!.click();
    setInputValue(confirmInput, 'a different password');

    await vi.waitFor(() => {
      const updatedLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
      expect(updatedLink).not.toBe(protectedLink);
    }, { timeout: 10000 });
    await flushPromises();

    expect(copyToClipboard).not.toHaveBeenCalled();
  });

  it('locks the page scroll while open and restores it on close', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    expect(document.getElementById('app')?.hasAttribute('inert')).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');

    wrapper.unmount();
    wrapper = null;

    expect(document.getElementById('app')?.hasAttribute('inert')).toBe(false);
    expect(document.body.style.overflow).toBe('');
  });
});
