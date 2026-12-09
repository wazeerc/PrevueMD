import type { VueWrapper } from "@vue/test-utils";
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import Footer from '../AppFooter.vue';
import Header from '../AppHeader.vue';
import MarkdownEditor from '../MarkdownEditor.vue';
import MarkdownPreview from '../MarkdownPreview.vue';
import PrevueMD from '../PrevueMD.vue';
import { setupTest } from './test-utils';

describe('PrevueMD', () => {
  let wrapper: VueWrapper;
  let store: ReturnType<typeof setupTest>['store'];

  beforeAll(() => {
    const testSetup = setupTest(PrevueMD);
    wrapper = testSetup.wrapper;
    store = testSetup.store;
  });

  afterAll(() => {
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('should render the component structure correctly', () => {

    expect(wrapper.findComponent(Header).exists()).toBe(true);
    expect(wrapper.findComponent(Footer).exists()).toBe(true);
    expect(wrapper.findComponent(MarkdownEditor).exists()).toBe(true);
    expect(wrapper.findComponent(MarkdownPreview).exists()).toBe(true);
  });

  it('should apply responsive classes correctly', () => {
    const main = wrapper.find('main');
    const section = wrapper.find('section');

    expect(main.classes()).toContain('flex-col');
    expect(section.classes()).toContain('w-full');
    expect(section.classes()).toContain('flex-col');
  });

  it('should open and close the share dialog from the header', async () => {
    store.$patch({ markdown: '# Share me' });
    await nextTick();

    await wrapper.find('button[aria-label="Share file"]').trigger('click');
    await nextTick();

    expect(document.body.querySelector('[role="dialog"][aria-labelledby="share-modal-title"]')).toBeTruthy();

    const closeButton = document.body.querySelector<HTMLButtonElement>(
      'button[aria-label="Close share dialog"]'
    );
    closeButton?.click();
    await nextTick();

    expect(document.body.querySelector('[aria-labelledby="share-modal-title"]')).toBeFalsy();
  });
});
