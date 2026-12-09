import { sanitizeSharedMarkup } from '@/utils/share-sanitizer';
import { describe, expect, it } from 'vitest';

describe('sanitizeSharedMarkup', () => {
  it('keeps ordinary markdown markup intact', () => {
    const markup = '<h1 id="hello">Hello</h1><p>Read <a href="https://example.com">more</a>.</p>';
    const result = sanitizeSharedMarkup(markup);

    expect(result.markup).toContain('<h1 id="hello">Hello</h1>');
    expect(result.markup).toContain('href="https://example.com"');
    expect(result.blockedRemoteImages).toBe(0);
  });

  it('opens external links safely in a new tab', () => {
    const result = sanitizeSharedMarkup('<p><a href="https://example.com">more</a></p>');

    expect(result.markup).toContain('target="_blank"');
    expect(result.markup).toContain('rel="noopener noreferrer nofollow"');
  });

  it('keeps internal anchor links in the same document', () => {
    const result = sanitizeSharedMarkup('<p><a href="#section">Jump</a></p>');

    expect(result.markup).toContain('href="#section"');
    expect(result.markup).not.toContain('target="_blank"');
  });

  it('allows mail, telephone, and relative links without a new tab', () => {
    const result = sanitizeSharedMarkup([
      '<p><a href="mailto:hello@example.com">Mail</a></p>',
      '<p><a href="tel:+123456789">Call</a></p>',
      '<p><a href="/docs/guide">Docs</a></p>',
    ].join(''));

    expect(result.markup).toContain('href="mailto:hello@example.com"');
    expect(result.markup).toContain('href="tel:+123456789"');
    expect(result.markup).toContain('href="/docs/guide"');
    expect(result.markup).not.toContain('target="_blank"');
  });

  it('opens protocol-relative external links safely in a new tab', () => {
    const result = sanitizeSharedMarkup('<p><a href="//example.com/page">External</a></p>');

    expect(result.markup).toContain('target="_blank"');
    expect(result.markup).toContain('rel="noopener noreferrer nofollow"');
  });

  it('removes dangerous elements', () => {
    const markup = [
      '<script>alert(1)</script>',
      '<iframe src="https://evil.example"></iframe>',
      '<form action="https://evil.example"><input name="x"></form>',
      '<svg><script>alert(1)</script></svg>',
      '<p>Safe text</p>',
    ].join('');

    const result = sanitizeSharedMarkup(markup);

    expect(result.markup).not.toContain('<script');
    expect(result.markup).not.toContain('<iframe');
    expect(result.markup).not.toContain('<form');
    expect(result.markup).not.toContain('<svg');
    expect(result.markup).toContain('Safe text');
  });

  it('drops unsafe link protocols and event handlers', () => {
    const markup = [
      '<p><a href="javascript:alert(1)">click</a></p>',
      '<p><a href="jav&#x09;ascript:alert(1)">tab</a></p>',
      '<p><a href="data:text/html,<script>alert(1)</script>">data</a></p>',
      '<p><img src="x" onerror="alert(1)" style="color:red"></p>',
    ].join('');

    const result = sanitizeSharedMarkup(markup);

    expect(result.markup).not.toContain('javascript:');
    expect(result.markup).not.toContain('data:text/html');
    expect(result.markup).not.toContain('onerror');
    expect(result.markup).not.toContain('style=');
  });

  it('blocks remote images by default and records the count', () => {
    const markup = [
      '<p><img src="https://tracker.example/pixel.png" alt="Tracking pixel"></p>',
      '<p><img src="/local-image.png" alt="Local"></p>',
    ].join('');

    const result = sanitizeSharedMarkup(markup);

    expect(result.blockedRemoteImages).toBe(1);
    expect(result.markup).not.toContain('https://tracker.example/pixel.png');
    expect(result.markup).toContain('Remote image blocked: Tracking pixel');
    expect(result.markup).toContain('src="/local-image.png"');
  });

  it('allows remote images when the reader opts in', () => {
    const markup = '<p><img src="https://example.com/image.png" alt="Photo"></p>';
    const result = sanitizeSharedMarkup(markup, { allowRemoteImages: true });

    expect(result.blockedRemoteImages).toBe(0);
    expect(result.markup).toContain('src="https://example.com/image.png"');
    expect(result.markup).toContain('loading="lazy"');
    expect(result.markup).toContain('referrerpolicy="no-referrer"');
  });

  it('blocks remote images with a protocol-relative URL by default', () => {
    const result = sanitizeSharedMarkup('<img src="//tracker.example/pixel.png" alt="">');

    expect(result.blockedRemoteImages).toBe(1);
    expect(result.markup).not.toContain('tracker.example');
  });

  it('allows safe inline image data URLs', () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const result = sanitizeSharedMarkup(`<img src="${dataUrl}" alt="Inline">`);

    expect(result.blockedRemoteImages).toBe(0);
    expect(result.markup).toContain(dataUrl);
  });

  it('removes data URLs that are not images', () => {
    const result = sanitizeSharedMarkup('<img src="data:text/html,<script>alert(1)</script>" alt="bad">');

    expect(result.markup).not.toContain('data:text/html');
  });

  it('removes SVG data URLs from images', () => {
    const result = sanitizeSharedMarkup(
      '<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+" alt="svg">'
    );

    expect(result.markup).not.toContain('data:image/svg+xml');
  });

  it('preserves disabled task-list checkboxes and their state', () => {
    const markup = [
      '<ul>',
      '<li><input type="checkbox" disabled checked> Done</li>',
      '<li><input type="checkbox" disabled> Pending</li>',
      '</ul>',
    ].join('');

    const result = sanitizeSharedMarkup(markup);

    expect(result.markup).toContain('checked');
    expect(result.markup.match(/type="checkbox"/g)).toHaveLength(2);
  });

  it('removes interactive or non-checkbox inputs', () => {
    const markup = [
      '<p><input type="text" value="untouched"></p>',
      '<p><input type="checkbox" onclick="alert(1)"></p>',
      '<p><input type="checkbox" disabled name="evil" value="x"></p>',
    ].join('');

    const result = sanitizeSharedMarkup(markup);

    expect(result.markup).not.toContain('type="text"');
    expect(result.markup).not.toContain('onclick');
    expect(result.markup).not.toContain('name="evil"');
    expect(result.markup.match(/type="checkbox"/g)).toHaveLength(1);
  });
});
