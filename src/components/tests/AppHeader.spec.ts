import { useStore } from "@/store";
import { VueWrapper } from "@vue/test-utils";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import AppHeader from "../AppHeader.vue";
import { setupTest } from "./test-utils";

describe('AppHeader component', () => {
  let store: ReturnType<typeof useStore>;
  let wrapper: VueWrapper;

  beforeAll(() => {
    const testStore = setupTest(AppHeader, {
      markdown: '# Test Markdown\nFor testing purposes ⚠️'
    });
    store = testStore.store;
    wrapper = testStore.wrapper;
  });

  it('should download markdown content on download btn click', async () => {
    let downloadButton = wrapper.find('button[aria-label="download Icon"]');

    await downloadButton.trigger('click');

    downloadButton = wrapper.find('button[aria-label="download Icon"]');
    expect(downloadButton.attributes("class")).toContain('motion-preset-rebound-left');
    expect(downloadButton.attributes("disabled")).toBeFalsy();
  });

  it('should disable download btn when markdown is empty', async () => {
    store.$patch({ markdown: '' });
    await nextTick();

    const downloadButton = wrapper.find('button[aria-label="download Icon"]');
    expect(downloadButton.attributes("disabled")).toBe("");
  });

  it('should render a share button that is disabled without markdown', async () => {
    store.$patch({ markdown: '' });
    await nextTick();

    const shareButton = wrapper.find('button[aria-label="Share note"]');
    expect(shareButton.exists()).toBe(true);
    expect(shareButton.attributes('disabled')).toBe('');
  });

  it('should emit share when the share button is clicked', async () => {
    store.$patch({ markdown: '# Share me' });
    await nextTick();

    const shareButton = wrapper.find('button[aria-label="Share note"]');
    expect(shareButton.attributes('disabled')).toBeUndefined();

    await shareButton.trigger('click');

    expect(wrapper.emitted('share')).toHaveLength(1);
  });

  it('should place a secondary share button between the theme toggle and download', () => {
    const buttons = wrapper.findAll('button');
    const labels = buttons.map((button) => button.attributes('aria-label'));

    expect(labels[0]).toMatch(/^(sun|moon) Icon$/);
    expect(labels[1]).toBe('Share note');
    expect(labels[2]).toBe('download Icon');

    const shareButton = buttons[1];
    const themeButton = buttons[0];
    const sharedStyling = [
      'rounded-md',
      'px-2',
      'py-1.5',
      'border-2',
      'border-neutral-300',
      'bg-transparent',
      'hover:bg-neutral-200',
      'text-neutral-800',
    ];

    for (const className of sharedStyling) {
      expect(themeButton.classes()).toContain(className);
      expect(shareButton.classes()).toContain(className);
    }

    const shareIcon = shareButton.find('div[alt]');
    const downloadIcon = buttons[2].find('div[alt]');
    expect(shareIcon.classes()).toContain('group-hover:motion-preset-seesaw-lg');
    expect(downloadIcon.classes()).toContain('group-hover:motion-preset-seesaw-lg');
    expect(shareIcon.classes()).not.toContain('group-hover:motion-preset-shake');
  });

  it('should display sun icon when theme is dark', () => {
    store.$patch({ theme: 'dark' });

    const themeButton = wrapper.findAll("button")[0]; // First button is theme toggle
    expect(themeButton.html()).toContain('sun');
  });

  it('should display moon icon when theme is light', async () => {
    await store.$patch({ theme: 'light' });
    await wrapper.vm.$nextTick();

    const themeButton = wrapper.findAll("button")[0]; // First button is theme toggle
    expect(themeButton.html()).toContain('moon');
  });

  it('should call toggleTheme when theme button is clicked', async () => {
    // Mock localStorage and document for toggleTheme
    const setItemMock = vi.fn();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: vi.fn(),
        setItem: setItemMock,
      },
      writable: true
    });

    const classListMock = {
      toggle: vi.fn()
    };
    Object.defineProperty(document.documentElement, 'classList', {
      value: classListMock,
      writable: true
    });

    const themeButton = wrapper.findAll("button")[0]; // First button is theme toggle
    const initialTheme = store.theme;

    await themeButton.trigger('click');
    await wrapper.vm.$nextTick();

    const newTheme = store.theme;
    expect(newTheme).not.toBe(initialTheme); // Theme should have toggled
    expect(setItemMock).toHaveBeenCalledWith('theme', newTheme);
  });
});
