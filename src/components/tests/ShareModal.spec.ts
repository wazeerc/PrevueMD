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
    const descriptionWords = description.split(/\s+/).filter(Boolean).length;
    expect(descriptionWords).toBeGreaterThanOrEqual(10);
    expect(descriptionWords).toBeLessThanOrEqual(12);
    expect(description).toContain('AES-256-GCM');
    expect(description).toContain('expiry time');
    expect(document.body.textContent).not.toContain('How this link stays secure');

    const input = await waitForGeneratedLink();
    expect(input.value).toMatch(/^http.+#\/share\/[A-Za-z0-9_-]+$/);
    expect(document.body.textContent).toContain('characters');
    expect(input.getAttribute('aria-describedby')).toBe('share-link-summary');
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

  it('does not render a clipped tooltip on the close button', async () => {
    wrapper = mountModal();

    const closeButton = document.body.querySelector<HTMLButtonElement>('button[aria-label="Close share dialog"]');
    await vi.waitFor(() => expect(document.activeElement).toBe(closeButton));

    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('marks the generated link stale when the expiry changes', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const expiry = document.body.querySelector<HTMLSelectElement>('#share-expiry')!;
    expiry.value = '1h';
    expiry.dispatchEvent(new Event('change'));
    await flushPromises();

    expect(document.body.textContent).toContain('Options changed — update the link');
    expect(expiry.value).toBe('1h');
    expect(
      Array.from(document.body.querySelectorAll('button')).some((button) => button.textContent?.includes('Update link'))
    ).toBe(true);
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
    expect(document.body.textContent).not.toContain('Options changed — update the link');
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

    const updateButton = Array.from(document.body.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Update link'));
    expect(updateButton).toBeTruthy();

    updateButton!.click();

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Password protected');
      const link = document.body.querySelector<HTMLInputElement>('#share-link')!;
      expect(link.value).toContain('#/share/');
    }, { timeout: 5000 });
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
    expect(findButtonByText('Update link')?.disabled).toBe(true);
    expect(findButtonByText('Copy link')?.disabled).toBe(true);

    setInputValue(passwordInput, 'long enough password');
    setInputValue(confirmInput, 'long enough password');
    await flushPromises();

    expect(document.body.textContent).not.toContain('Use at least 8 characters.');
    expect(findButtonByText('Update link')?.disabled).toBe(false);
    expect(findButtonByText('Copy link')?.disabled).toBe(false);

    setInputValue(confirmInput, 'a different password');
    await flushPromises();

    expect(document.body.textContent).toContain('Passwords do not match.');
    expect(findButtonByText('Update link')?.disabled).toBe(true);
    expect(findButtonByText('Copy link')?.disabled).toBe(true);
  });

  it('marks a protected link stale when the password changes', async () => {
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
    await flushPromises();

    findButtonByText('Update link')!.click();
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('Password protected');
    }, { timeout: 5000 });

    setInputValue(passwordInput, 'second secret 2');
    setInputValue(confirmInput, 'second secret 2');
    await flushPromises();

    expect(document.body.textContent).toContain('Options changed — update the link');
    expect(findButtonByText('Update link')?.disabled).toBe(false);

    const originalLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
    findButtonByText('Copy link')!.click();

    await vi.waitFor(() => {
      const regeneratedLink = document.body.querySelector<HTMLInputElement>('#share-link')!.value;
      expect(regeneratedLink).not.toBe(originalLink);
      expect(copyToClipboard).toHaveBeenCalledWith(regeneratedLink);
    }, { timeout: 5000 });
  });

  it('records the expiry selected when generation starts', async () => {
    wrapper = mountModal();
    await waitForGeneratedLink();

    const expiry = document.body.querySelector<HTMLSelectElement>('#share-expiry')!;
    expiry.value = '1h';
    expiry.dispatchEvent(new Event('change'));
    await flushPromises();

    findButtonByText('Update link')!.click();

    expiry.value = '30d';
    expiry.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      expect(findButtonByText('Copy link')?.disabled).toBe(false);
      expect(document.body.textContent).toContain('Options changed — update the link');
    }, { timeout: 5000 });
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
      expect(document.body.textContent).toContain('Options changed — update the link');
    }, { timeout: 5000 });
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
