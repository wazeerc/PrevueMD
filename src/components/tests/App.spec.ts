import App from '@/App.vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';

const storeMock = vi.hoisted(() => ({
  setMarkdown: vi.fn(),
  handleParseMarkdown: vi.fn().mockResolvedValue(undefined),
  getMarkdown: '',
}));

vi.mock('@/store', () => ({
  useStore: () => storeMock,
}));

const EditorStub = defineComponent({
  name: 'PrevueMD',
  setup: () => () => h('div', { 'data-test': 'editor-view' }),
});

const SharedDocumentViewStub = defineComponent({
  name: 'SharedDocumentView',
  props: { token: { type: String, required: true } },
  emits: ['openInEditor'],
  setup(props) {
    return () => h('div', {
      'data-test': 'shared-view',
      'data-token': props.token,
    });
  },
});

function navigate(hash = ''): void {
  history.replaceState(null, '', hash.length > 0 ? `/${hash}` : '/');
}

function mountApp(): VueWrapper {
  return mount(App, {
    global: {
      stubs: {
        PrevueMD: EditorStub,
        SharedDocumentView: SharedDocumentViewStub,
      },
    },
  });
}

describe('App', () => {
  let wrapper: VueWrapper | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    storeMock.getMarkdown = '';
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    navigate();
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    navigate();
    document.body.innerHTML = '';
  });

  it('renders the editor when the location has no share hash', () => {
    wrapper = mountApp();

    expect(wrapper.find('[data-test="editor-view"]').exists()).toBe(true);
    expect(wrapper.find('[data-test="shared-view"]').exists()).toBe(false);
  });

  it('renders the shared note view for a share hash', () => {
    navigate('#/share/token-123');
    wrapper = mountApp();

    const sharedView = wrapper.find('[data-test="shared-view"]');
    expect(sharedView.exists()).toBe(true);
    expect(sharedView.attributes('data-token')).toBe('token-123');
    expect(wrapper.find('[data-test="editor-view"]').exists()).toBe(false);
  });

  it('reacts to hash changes while mounted', async () => {
    wrapper = mountApp();
    expect(wrapper.find('[data-test="editor-view"]').exists()).toBe(true);

    navigate('#/share/another-token');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await nextTick();

    expect(wrapper.find('[data-test="shared-view"]').attributes('data-token')).toBe('another-token');
    expect(wrapper.find('[data-test="editor-view"]').exists()).toBe(false);
  });

  it('opens a shared note in the editor and clears the hash', async () => {
    navigate('#/share/token-123');
    wrapper = mountApp();

    wrapper.findComponent(SharedDocumentViewStub).vm.$emit('openInEditor', '# Loaded note');
    await nextTick();

    expect(window.confirm).toHaveBeenCalled();
    expect(storeMock.setMarkdown).toHaveBeenCalledWith('# Loaded note', { persistDraft: false });
    expect(storeMock.handleParseMarkdown).toHaveBeenCalledWith('# Loaded note');
    expect(window.location.hash).toBe('');
    expect(wrapper.find('[data-test="editor-view"]').exists()).toBe(true);
    expect(wrapper.find('[data-test="shared-view"]').exists()).toBe(false);
  });

  it('keeps the shared note open when the reader cancels the editor confirmation', async () => {
    navigate('#/share/token-123');
    wrapper = mountApp();
    storeMock.getMarkdown = '# Existing note';
    vi.mocked(window.confirm).mockReturnValue(false);

    wrapper.findComponent(SharedDocumentViewStub).vm.$emit('openInEditor', '# Loaded note');
    await nextTick();

    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining('This will replace the note currently in your editor.')
    );
    expect(storeMock.setMarkdown).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/share/token-123');
    expect(wrapper.find('[data-test="shared-view"]').exists()).toBe(true);
  });
});
