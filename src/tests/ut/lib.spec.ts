/* eslint-disable */
//? Disabling linting because this is a test file and several functions are mocked
import { cn, copyToClipboard, createFocusTrap, debounce, downloadMarkdownFile, warnBeforeUnload } from '@/utils/lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock the toastification library
vi.mock('vue-toastification', () => ({
  useToast: vi.fn(() => ({
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn()
  }))
}));

import { useToast } from 'vue-toastification';

describe('cn utility function', () => {
  it('should handle conditional classes', () => {
    expect(cn('base', true && 'included', false && 'excluded')).toBe('base included');
  });

  it('should merge tailwind classes properly', () => {
    expect(cn('p-4 bg-red-500', 'p-8')).toBe('bg-red-500 p-8');
  });

  it('should handle null and undefined values', () => {
    expect(cn('valid', null, undefined, 'also-valid')).toBe('valid also-valid');
  });
});

describe('copyToClipboard function', () => {
  let mockToast: { success: any; error: any; };

  beforeEach(() => {
    mockToast = {
      success: vi.fn(),
      error: vi.fn()
    };
    (useToast as any).mockReturnValue(mockToast);
  });

  it('should copy text to clipboard', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn() },
      writable: true
    });

    const copied = await copyToClipboard('Test');

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Test');
    expect(mockToast.success).toHaveBeenCalledWith('Copied to clipboard!');
    expect(copied).toBe(true);
  });

  it('should show error toast when copying fails', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('Clipboard error')) },
      writable: true
    });

    const copied = await copyToClipboard('Test');

    expect(mockToast.error).toHaveBeenCalledWith('Failed to copy to clipboard: Error: Clipboard error');
    expect(copied).toBe(false);
  });
});

describe('downloadMarkdownFile function', () => {
  let mockToast: { info: any; error: any; warning: any; };

  beforeEach(() => {
    mockToast = {
      info: vi.fn(),
      error: vi.fn(),
      warning: vi.fn()
    };
    (useToast as any).mockReturnValue(mockToast);
  });

  it('should prepare the markdown file for download', () => {
    const mockNow = 946684800000;
    const originalURL = globalThis.URL;
    globalThis.URL = {
      ...originalURL,
      createObjectURL: vi.fn().mockReturnValue('blob:test-url'),
      revokeObjectURL: vi.fn()
    } as unknown as typeof globalThis.URL;

    const markdown = '# Hello\n\nThis is a markdown file';
    const anchor = document.createElement('a');

    vi.spyOn(document, 'createElement').mockReturnValue(anchor);
    vi.spyOn(anchor, 'click').mockImplementation(() => { });
    vi.spyOn(Date, 'now').mockReturnValue(mockNow);

    downloadMarkdownFile(markdown);

    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(anchor.download).toBe(`prevued-${mockNow}.md`);
    expect(anchor.href).toBe('blob:test-url');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-url');
    expect(mockToast.info).toHaveBeenCalledWith('Markdown file downloading...');

    globalThis.URL = originalURL;

    vi.restoreAllMocks();
  });

  it('should display a warning if markdown is empty', () => {
    downloadMarkdownFile('');
    expect(mockToast.warning).toHaveBeenCalledWith('Did you forget to write something?');
  });

  it('should display a warning if markdown is only whitespace', () => {
    downloadMarkdownFile('   ');
    expect(mockToast.warning).toHaveBeenCalledWith('Did you forget to write something?');
  });

  it('should show error toast when download fails', () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      throw new Error('Download error');
    });

    downloadMarkdownFile('# Test');
    expect(mockToast.error).toHaveBeenCalledWith('Failed to download markdown file: Error: Download error.');
  });
});

describe('warnBeforeUnload function', () => {
  it('should add beforeunload event listener', () => {
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
    warnBeforeUnload();

    expect(addEventListenerSpy).toHaveBeenCalledWith('beforeunload', expect.any(Function));
  });

  it('should prevent the default action when leaving the page', () => {
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');

    warnBeforeUnload();

    const handler = addEventListenerSpy.mock.calls
      .find(([eventName]) => eventName === 'beforeunload')?.[1] as unknown as
      (event: BeforeUnloadEvent) => string;
    const event = { preventDefault: vi.fn() };

    handler(event as unknown as BeforeUnloadEvent);

    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('should throw an error if the event listener fails to attach', () => {
    vi.spyOn(window, 'addEventListener').mockImplementation(() => {
      throw new Error('Mock error');
    });

    expect(() => warnBeforeUnload()).toThrow('Failed to set up warning before unload: Error: Mock error');
  });
});

describe('debounce function', () => {
  it('should debounce function calls', () => {
    vi.useFakeTimers();

    const mockFn = vi.fn();
    const debouncedFn = debounce(mockFn);

    debouncedFn();
    debouncedFn();
    debouncedFn();

    expect(mockFn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(251);
    expect(mockFn).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });
});

describe('createFocusTrap', () => {
  function createContainer(): HTMLElement {
    const container = document.createElement('div');
    const btn1 = document.createElement('button');
    const btn2 = document.createElement('button');
    const btn3 = document.createElement('button');
    container.append(btn1, btn2, btn3);
    document.body.appendChild(container);
    return container;
  }

  function removeContainer(container: HTMLElement): void {
    document.body.removeChild(container);
  }

  it('should focus the first focusable element on activate', () => {
    const container = createContainer();
    const trap = createFocusTrap(container);
    trap.activate();

    const firstButton = container.querySelector('button') as HTMLElement;
    expect(document.activeElement).toBe(firstButton);

    trap.deactivate();
    removeContainer(container);
  });

  it('should wrap focus from last to first on Tab', () => {
    const container = createContainer();
    const trap = createFocusTrap(container);
    trap.activate();

    const buttons = container.querySelectorAll('button');
    buttons[buttons.length - 1].focus();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(buttons[0]);

    trap.deactivate();
    removeContainer(container);
  });

  it('should include summary elements when trapping focus', () => {
    const container = document.createElement('div');
    const button = document.createElement('button');
    const details = document.createElement('details');
    const summary = document.createElement('summary');

    details.append(summary);
    container.append(button, details);
    document.body.appendChild(container);

    const trap = createFocusTrap(container);
    trap.activate();
    summary.focus();

    const preventDefault = vi.fn();
    document.dispatchEvent(Object.assign(new KeyboardEvent('keydown', { key: 'Tab' }), { preventDefault }));

    expect(preventDefault).toHaveBeenCalled();
    expect(document.activeElement).toBe(button);

    trap.deactivate();
    removeContainer(container);
  });

  it('should wrap focus from first to last on Shift+Tab', () => {
    const container = createContainer();
    const trap = createFocusTrap(container);
    trap.activate();

    const buttons = container.querySelectorAll('button');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);

    trap.deactivate();
    removeContainer(container);
  });

  it('should call onEscape callback when Escape is pressed', () => {
    const container = createContainer();
    const onEscape = vi.fn();
    const trap = createFocusTrap(container, { onEscape });
    trap.activate();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);

    trap.deactivate();
    removeContainer(container);
  });

  it('should return last focused element on deactivate', () => {
    const container = createContainer();
    const trap = createFocusTrap(container);
    trap.activate();

    const buttons = container.querySelectorAll('button');
    buttons[1].focus();

    expect(trap.deactivate()).toBe(buttons[1]);
    removeContainer(container);
  });
});
