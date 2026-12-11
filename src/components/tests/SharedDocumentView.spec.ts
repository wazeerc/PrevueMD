import { useStore } from '@/store';
import { copyToClipboard } from '@/utils/lib';
import { createShareToken } from '@/utils/share';
import { VueWrapper, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SharedDocumentView from '../SharedDocumentView.vue';

vi.mock('@/utils/lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/lib')>();
  return { ...actual, copyToClipboard: vi.fn() };
});

const DAY = 24 * 60 * 60 * 1000;
const originalTitle = 'PrevueMD - A real-time Markdown editor';

function tamperWithToken(token: string): string {
  const binary = atob(token.replaceAll('-', '+').replaceAll('_', '/').padEnd(
    token.length + (4 - (token.length % 4)) % 4,
    '='
  ));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  bytes[bytes.length - 1] ^= 0xff;

  let tampered = '';
  for (const byte of bytes) tampered += String.fromCharCode(byte);
  return btoa(tampered).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function mountView(token: string): Promise<VueWrapper> {
  const pinia = createPinia();
  setActivePinia(pinia);
  useStore();

  document.head.innerHTML = '<meta name="robots" content="index, follow">';
  document.title = originalTitle;
  document.body.innerHTML = '<div id="app"></div>';

  const wrapper = mount(SharedDocumentView, {
    attachTo: document.body,
    props: { token },
    global: { plugins: [pinia] },
  });
  return wrapper;
}

async function waitForCondition(predicate: () => boolean, timeout = 8000): Promise<void> {
  await vi.waitFor(() => expect(predicate()).toBe(true), { timeout });
}

describe('SharedDocumentView', { timeout: 15_000 }, () => {
  let wrapper: VueWrapper | null = null;

  beforeEach(() => {
    vi.mocked(copyToClipboard).mockResolvedValue(true);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  it('decrypts and renders a shared file without a password', async () => {
    const markdown = '# Shared heading\n\nBody text with **bold**.';
    const { token } = await createShareToken({ markdown, expiresAt: Date.now() + 7 * DAY });
    wrapper = await mountView(token);

    await waitForCondition(() => wrapper!.find('article').exists());

    expect(wrapper.text()).toContain('Shared heading');
    expect(wrapper.text()).toContain('Body text with');
    expect(wrapper.find('article strong').text()).toBe('bold');
    expect(wrapper.text()).toContain('Shared file');
    expect(wrapper.text()).toContain('Expires in 7 days');
    expect(wrapper.find('footer').text()).not.toContain('Create your own file');
    expect(document.title).toContain('Shared heading');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');

    wrapper.unmount();
    wrapper = null;
    expect(document.title).toBe(originalTitle);
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
  });

  it('shows the expired state without revealing the file', async () => {
    const { token } = await createShareToken({
      markdown: '# Should never render',
      expiresAt: Date.now() - 1000,
    });
    wrapper = await mountView(token);

    await waitForCondition(() => wrapper!.text().includes('This share link has expired'));

    expect(wrapper.text()).toContain('This share link has expired');
    expect(wrapper.text()).not.toContain('Should never render');
    expect(wrapper.find('article').exists()).toBe(false);
  });

  it('asks for a password and rejects the wrong one', async () => {
    const markdown = '# Protected file';
    const { token } = await createShareToken({ markdown, password: 'correct password' });
    wrapper = await mountView(token);

    await waitForCondition(() => wrapper!.text().includes('Password required'));

    expect(wrapper.text()).not.toContain('Tip: passwords are never stored');

    const passwordInput = wrapper.find<HTMLInputElement>('#shared-file-password');
    await passwordInput.setValue('wrong password');
    await wrapper.find('form').trigger('submit');

    await waitForCondition(() => wrapper!.text().includes('That password is incorrect'));
    expect(wrapper.find('article').exists()).toBe(false);

    await passwordInput.setValue('correct password');
    await wrapper.find('form').trigger('submit');

    await waitForCondition(() => wrapper!.find('article').exists());
    expect(wrapper.text()).toContain('Protected file');
  });

  it('asks for a password when the submitted password is empty', async () => {
    const { token } = await createShareToken({ markdown: '# Protected file', password: 'correct password' });
    wrapper = await mountView(token);

    await waitForCondition(() => wrapper!.text().includes('Password required'));

    await wrapper.find('form').trigger('submit');

    expect(wrapper.text()).toContain('Enter the password to unlock this file.');
    expect(wrapper.find('article').exists()).toBe(false);
  });

  it('labels links that never expire', async () => {
    const { token } = await createShareToken({ markdown: '# Forever file', expiresAt: null });
    wrapper = await mountView(token);

    await waitForCondition(() => wrapper!.find('article').exists());

    expect(wrapper.text()).toContain('No expiry');
    expect(wrapper.text()).toContain('Forever file');
  });

  it('shows an error for a damaged link', async () => {
    const { token } = await createShareToken({ markdown: '# Tampered' });
    wrapper = await mountView(tamperWithToken(token));

    await waitForCondition(() => wrapper!.text().includes("This link can't be opened"));

    expect(wrapper.text()).toContain('This share link is invalid or damaged');
    expect(wrapper.find('article').exists()).toBe(false);
  });

  it('blocks remote images until the reader opts in', async () => {
    const markdown = '![Pixel](https://tracker.example/pixel.png)';
    const { token } = await createShareToken({ markdown });
    wrapper = await mountView(token);

    await waitForCondition(() => wrapper!.find('article').exists());

    expect(wrapper.text()).toContain('1 remote image was blocked');
    expect(wrapper.find('article img').exists()).toBe(false);
    expect(wrapper.find('.shared-blocked-image').attributes('aria-label')).toBe(
      'Remote image blocked: Pixel'
    );

    const loadButton = wrapper.findAll('button')
      .find((button) => button.text().includes('Load remote images'));
    await loadButton!.trigger('click');
    await flushPromises();

    expect(wrapper.find('article img').attributes('src')).toBe('https://tracker.example/pixel.png');
    expect(wrapper.text()).not.toContain('remote image was blocked');
  });

  it('keeps in-file anchors inside the view and prevents default navigation', async () => {
    const markdown = [
      '# Contents',
      '',
      '[Jump to target](#target)',
      '[Missing target](#missing)',
      '[Empty target](#)',
      '[Hash route](#/share/other)',
      '',
      '## Target',
      '',
      'Body.',
    ].join('\n');
    const { token } = await createShareToken({ markdown });
    wrapper = await mountView(token);

    await waitForCondition(() => wrapper!.find('article').exists());

    const scrollIntoView = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;

    const clickAnchor = (selector: string): MouseEvent => {
      const anchor = wrapper!.find(`article a[href="${selector}"]`);
      const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      anchor.element.dispatchEvent(clickEvent);
      return clickEvent;
    };

    try {
      const targetClick = clickAnchor('#target');
      expect(targetClick.defaultPrevented).toBe(true);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);

      expect(clickAnchor('#missing').defaultPrevented).toBe(true);
      expect(clickAnchor('#').defaultPrevented).toBe(true);
      expect(clickAnchor('#/share/other').defaultPrevented).toBe(true);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it('copies the markdown and opens it in the editor', async () => {
    const markdown = '# Copy me\n\nSome content.';
    const { token } = await createShareToken({ markdown });
    wrapper = await mountView(token);

    await waitForCondition(() => wrapper!.find('article').exists());

    const copyButton = wrapper.findAll('button')
      .find((button) => button.text().includes('Copy markdown'));
    await copyButton!.trigger('click');
    await flushPromises();

    expect(copyToClipboard).toHaveBeenCalledWith(markdown);
    expect(wrapper.text()).toContain('Markdown copied to clipboard.');

    const editorButton = wrapper.findAll('button')
      .find((button) => button.text().includes('Open in editor'));
    await editorButton!.trigger('click');

    expect(wrapper.emitted('openInEditor')).toEqual([[markdown]]);
  });

  it('does not announce a copy when the clipboard write fails', async () => {
    const { token } = await createShareToken({ markdown: '# Copy failure' });
    wrapper = await mountView(token);
    await waitForCondition(() => wrapper!.find('article').exists());

    vi.mocked(copyToClipboard).mockResolvedValueOnce(false);

    const copyButton = wrapper.findAll('button')
      .find((button) => button.text().includes('Copy markdown'));
    await copyButton!.trigger('click');
    await flushPromises();

    expect(wrapper.text()).not.toContain('Markdown copied to clipboard.');
  });
});
