const SAFE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;
const ALLOWED_IMAGE_DATA_URL = /^data:image\//i;
const BLOCKED_TAGS = new Set([
  'base',
  'button',
  'embed',
  'form',
  'frame',
  'frameset',
  'iframe',
  'link',
  'math',
  'meta',
  'object',
  'option',
  'script',
  'select',
  'style',
  'svg',
  'textarea',
  'title',
]);

export interface SanitizeSharedMarkupOptions {
  allowRemoteImages?: boolean;
}

export interface SanitizedSharedMarkup {
  markup: string;
  blockedRemoteImages: number;
}

/**
 * Sanitizes parser output before it is rendered with `v-html` for a shared
 * note. Markdown is parsed without raw HTML, so this is defense in depth:
 * dangerous elements and attributes are removed, unsafe URL schemes are
 * dropped, and remote images are blocked unless the viewer opts in.
 */
export function sanitizeSharedMarkup(
  markup: string,
  options: SanitizeSharedMarkupOptions = {}
): SanitizedSharedMarkup {
  const documentNode = new DOMParser().parseFromString(markup, 'text/html');
  const blockedRemoteImages: HTMLImageElement[] = [];

  for (const element of Array.from(documentNode.body.querySelectorAll('*'))) {
    const tagName = element.tagName.toLowerCase();

    if (tagName === 'input') {
      sanitizeTaskCheckbox(element as HTMLInputElement);
      continue;
    }

    if (BLOCKED_TAGS.has(tagName)) {
      element.remove();
      continue;
    }

    sanitizeAttributes(element);

    if (tagName === 'a') sanitizeAnchor(element as HTMLAnchorElement);
    if (tagName === 'img') sanitizeImage(element as HTMLImageElement, options, blockedRemoteImages);
  }

  for (const image of blockedRemoteImages) {
    image.replaceWith(createBlockedImagePlaceholder(image.alt, image.ownerDocument));
  }

  return {
    markup: documentNode.body.innerHTML,
    blockedRemoteImages: blockedRemoteImages.length,
  };
}

function sanitizeTaskCheckbox(input: HTMLInputElement): void {
  const isTaskCheckbox = input.type === 'checkbox' && input.disabled;

  if (!isTaskCheckbox) {
    input.remove();
    return;
  }

  const checked = input.hasAttribute('checked');

  for (const attribute of Array.from(input.attributes)) {
    input.removeAttribute(attribute.name);
  }

  input.setAttribute('type', 'checkbox');
  input.setAttribute('disabled', '');
  if (checked) input.setAttribute('checked', '');
}

function sanitizeAttributes(element: Element): void {
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase();

    if (name.startsWith('on') || name === 'style' || name === 'srcdoc' || name === 'formaction' || name === 'srcset') {
      element.removeAttribute(attribute.name);
    }
  }
}

function sanitizeAnchor(anchor: HTMLAnchorElement): void {
  const href = anchor.getAttribute('href');
  if (href === null) return;

  const normalized = href.trim();

  if (normalized.startsWith('#')) return;

  if (!isSafeLinkUrl(normalized)) {
    anchor.removeAttribute('href');
    anchor.setAttribute('title', 'Unsafe link removed');
    return;
  }

  if (isRemoteUrl(normalized)) {
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer nofollow');
  }
}

function sanitizeImage(
  image: HTMLImageElement,
  options: SanitizeSharedMarkupOptions,
  blockedRemoteImages: HTMLImageElement[]
): void {
  image.removeAttribute('srcset');
  image.removeAttribute('loading');

  const src = image.getAttribute('src');
  if (src === null) return;

  const normalized = src.trim();

  if (isRemoteUrl(normalized) && !(options.allowRemoteImages ?? false)) {
    image.removeAttribute('src');
    image.removeAttribute('width');
    image.removeAttribute('height');
    blockedRemoteImages.push(image);
    return;
  }

  if (!isSafeImageUrl(normalized)) {
    image.removeAttribute('src');
    image.setAttribute('title', 'Unsafe image removed');
    return;
  }

  if (isRemoteUrl(normalized)) {
    image.setAttribute('loading', 'lazy');
    image.setAttribute('referrerpolicy', 'no-referrer');
  }
}

function isRemoteUrl(url: string): boolean {
  const normalized = stripControlCharacters(url);
  return /^https?:/i.test(normalized) || normalized.startsWith('//');
}

function isSafeImageUrl(url: string): boolean {
  const normalized = stripControlCharacters(url);

  if (ALLOWED_IMAGE_DATA_URL.test(normalized)) {
    return SAFE_IMAGE_DATA_URL.test(normalized);
  }
  if (/^https?:\/\//i.test(normalized) || normalized.startsWith('//')) {
    return true;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(normalized)) {
    return false;
  }
  return true;
}

function isSafeLinkUrl(url: string): boolean {
  const normalized = stripControlCharacters(url);

  if (normalized.startsWith('//')) return true;

  const protocolMatch = /^([a-z][a-z0-9+.-]*):/i.exec(normalized);
  if (!protocolMatch) return true;

  return SAFE_LINK_PROTOCOLS.has(`${protocolMatch[1].toLowerCase()}:`);
}

function stripControlCharacters(value: string): string {
  return value.replace(/[\u0000-\u0020\u007f]+/g, '');
}

function createBlockedImagePlaceholder(alt: string, ownerDocument: Document): HTMLElement {
  const placeholder = ownerDocument.createElement('span');
  const label = alt.trim().length > 0 ? `Remote image blocked: ${alt.trim()}` : 'Remote image blocked';

  placeholder.className = 'shared-blocked-image';
  placeholder.setAttribute('role', 'img');
  placeholder.setAttribute('aria-label', label);
  placeholder.textContent = label;
  return placeholder;
}
