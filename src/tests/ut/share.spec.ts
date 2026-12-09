import {
  buildShareUrl,
  createShareToken,
  extractShareTitle,
  formatShareExpiry,
  inspectShareToken,
  isShareHash,
  openShareToken,
  parseShareHash,
  ShareLinkError,
  shareErrorMessage,
  shareExpiryToTimestamp,
  SHARE_EXPIRY_OPTIONS,
} from '@/utils/share';
import { describe, expect, it, vi } from 'vitest';

const DAY = 24 * 60 * 60 * 1000;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function tamperWithToken(token: string): string {
  const binary = atob(token.replaceAll('-', '+').replaceAll('_', '/').padEnd(
    token.length + (4 - (token.length % 4)) % 4,
    '='
  ));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  bytes[bytes.length - 1] ^= 0xff;
  return toBase64Url(bytes);
}

function flipEnvelopeFlag(token: string, flag: number): string {
  const binary = atob(token.replaceAll('-', '+').replaceAll('_', '/').padEnd(
    token.length + (4 - (token.length % 4)) % 4,
    '='
  ));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  bytes[1] ^= flag;
  return toBase64Url(bytes);
}

function craftEnvelope(overrides: { version?: number; flags?: number; iterations?: number } = {}): string {
  const bytes = new Uint8Array(82);
  const version = overrides.version ?? 1;
  const flags = overrides.flags ?? 0;
  const iterations = overrides.iterations ?? 0;

  bytes[0] = version;
  bytes[1] = flags;
  bytes[2] = (iterations >>> 24) & 0xff;
  bytes[3] = (iterations >>> 16) & 0xff;
  bytes[4] = (iterations >>> 8) & 0xff;
  bytes[5] = iterations & 0xff;
  return toBase64Url(bytes);
}

describe('extractShareTitle', () => {
  it('uses the first markdown heading', () => {
    expect(extractShareTitle('# Hello World\n\nBody')).toBe('Hello World');
  });

  it('strips inline markdown from the heading', () => {
    expect(extractShareTitle('## **Bold** and [link](https://example.com)')).toBe('Bold and link');
  });

  it('falls back to the first non-empty line', () => {
    expect(extractShareTitle('\n\nJust a sentence\nAnother line')).toBe('Just a sentence');
  });

  it('falls back to a default title for empty content', () => {
    expect(extractShareTitle('   \n\n')).toBe('Untitled file');
  });

  it('truncates long titles', () => {
    const title = extractShareTitle(`# ${'a'.repeat(200)}`);

    expect(title.endsWith('…')).toBe(true);
    expect(title.length).toBe(120);
  });

  it('processes bracket-heavy first lines in bounded time', () => {
    const startedAt = performance.now();
    const title = extractShareTitle(`# ${'['.repeat(100_000)}`);

    expect(title.length).toBeLessThanOrEqual(120);
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });

  it('preserves link text when a long title is truncated', () => {
    const longUrl = `https://example.com/${'a'.repeat(1000)}`;

    expect(extractShareTitle(`# See [link](${longUrl})`)).toBe('See link');
  });

  it('preserves link text when a truncated URL contains brackets', () => {
    const longUrl = `https://[::1]/${'a'.repeat(1000)}`;

    expect(extractShareTitle(`# See [link](${longUrl})`)).toBe('See link');
  });
});

describe('shareExpiryToTimestamp', () => {
  const now = 1_700_000_000_000;

  it('converts every duration option', () => {
    expect(shareExpiryToTimestamp('1h', now)).toBe(now + 60 * 60 * 1000);
    expect(shareExpiryToTimestamp('1d', now)).toBe(now + DAY);
    expect(shareExpiryToTimestamp('7d', now)).toBe(now + 7 * DAY);
    expect(shareExpiryToTimestamp('30d', now)).toBe(now + 30 * DAY);
    expect(shareExpiryToTimestamp('never', now)).toBeNull();
  });

  it('exposes the options used by the sharing dialog', () => {
    expect(SHARE_EXPIRY_OPTIONS.map((option) => option.value)).toEqual(['1h', '1d', '7d', '30d', 'never']);
  });
});

describe('formatShareExpiry', () => {
  const now = 1_700_000_000_000;

  it('describes links without an expiry', () => {
    expect(formatShareExpiry(null, now)).toBe('No expiry');
  });

  it('describes expired links', () => {
    expect(formatShareExpiry(now, now)).toBe('Expired');
    expect(formatShareExpiry(now - 1, now)).toBe('Expired');
  });

  it('describes minute, hour, and day scale countdowns', () => {
    expect(formatShareExpiry(now + 30_000, now)).toBe('Expires in less than a minute');
    expect(formatShareExpiry(now + 5 * 60_000, now)).toBe('Expires in 5 minutes');
    expect(formatShareExpiry(now + 2 * 60 * 60_000, now)).toBe('Expires in 2 hours');
    expect(formatShareExpiry(now + 3 * DAY, now)).toBe('Expires in 3 days');
  });

  it('uses singular units for one minute, hour, or day remaining', () => {
    expect(formatShareExpiry(now + 60_000, now)).toBe('Expires in 1 minute');
    expect(formatShareExpiry(now + 60 * 60_000, now)).toBe('Expires in 1 hour');
    expect(formatShareExpiry(now + DAY, now)).toBe('Expires in 1 day');
  });
});

describe('share tokens', () => {
  const markdown = '# Secret plan\n\n- step one\n- step two 🚀\n\n```ts\nconst x = 42;\n```';

  it('round-trips markdown, title, and timestamps', async () => {
    const createdAt = 1_700_000_000_000;
    const expiresAt = createdAt + 7 * DAY;
    const { token, expiresAt: returnedExpiry, passwordProtected } = await createShareToken({
      markdown,
      now: createdAt,
      expiresAt,
    });
    const payload = await openShareToken(token, { now: createdAt + 1000 });

    expect(returnedExpiry).toBe(expiresAt);
    expect(passwordProtected).toBe(false);
    expect(payload).toMatchObject({
      v: 1,
      title: 'Secret plan',
      markdown,
      createdAt,
      expiresAt,
    });
  });

  it('keeps the fragment payload URI-safe', async () => {
    const { token } = await createShareToken({ markdown });

    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('compresses repetitive content', async () => {
    const repetitive = `# Files\n\n${'The same line over and over again.\n\n'.repeat(120)}`;
    const { token } = await createShareToken({ markdown: repetitive });
    const untouched = await createShareToken({ markdown: 'x' });

    expect(inspectShareToken(token).compressed).toBe(true);
    expect(untouched.token.length).toBeGreaterThan(0);
    expect((await openShareToken(token)).markdown).toBe(repetitive);
  });

  it('protects password links and verifies the password', async () => {
    const { token, passwordProtected } = await createShareToken({ markdown, password: 'correct horse battery' });
    const info = inspectShareToken(token);

    expect(passwordProtected).toBe(true);
    expect(info.passwordProtected).toBe(true);

    await expect(openShareToken(token)).rejects.toMatchObject({ code: 'password-required' });
    await expect(openShareToken(token, { password: 'wrong password' }))
      .rejects.toMatchObject({ code: 'incorrect-password' });

    const payload = await openShareToken(token, { password: 'correct horse battery' });
    expect(payload.markdown).toBe(markdown);
  });

  it('rejects expired links', async () => {
    const createdAt = 1_700_000_000_000;
    const expiresAt = createdAt + 60 * 60 * 1000;
    const { token } = await createShareToken({ markdown, now: createdAt, expiresAt });

    await expect(openShareToken(token, { now: expiresAt })).rejects.toMatchObject({ code: 'expired' });

    try {
      await openShareToken(token, { now: expiresAt + 1 });
    } catch (error) {
      expect(error).toBeInstanceOf(ShareLinkError);
      expect((error as ShareLinkError).expiresAt).toBe(expiresAt);
    }
  });

  it('accepts links that never expire', async () => {
    const { token } = await createShareToken({ markdown, expiresAt: null });

    await expect(openShareToken(token, { now: Date.now() + 100 * DAY })).resolves.toMatchObject({ markdown });
  });

  it('rejects tampered tokens', async () => {
    const { token } = await createShareToken({ markdown });

    await expect(openShareToken(tamperWithToken(token))).rejects.toMatchObject({ code: 'corrupt' });
  });

  it('authenticates the envelope flags with the ciphertext', async () => {
    const repetitive = `# Files\n\n${'Repeated content for compression. '.repeat(1000)}`;
    const { token } = await createShareToken({ markdown: repetitive });
    expect(inspectShareToken(token).compressed).toBe(true);

    await expect(openShareToken(flipEnvelopeFlag(token, 0b10)))
      .rejects.toMatchObject({ code: 'corrupt' });
  });

  it('rejects malformed tokens', async () => {
    await expect(openShareToken('')).rejects.toMatchObject({ code: 'malformed' });
    await expect(openShareToken('not*base64')).rejects.toMatchObject({ code: 'malformed' });
    await expect(openShareToken('abcde')).rejects.toMatchObject({ code: 'malformed' });
    await expect(openShareToken(toBase64Url(new Uint8Array([1, 0]))))
      .rejects.toMatchObject({ code: 'malformed' });
  });

  it('rejects tokens from unsupported versions', async () => {
    const bytes = new Uint8Array(80);
    bytes[0] = 99;
    bytes[1] = 0;

    expect(() => inspectShareToken(toBase64Url(bytes))).toThrow(ShareLinkError);
    await expect(openShareToken(toBase64Url(bytes))).rejects.toMatchObject({ code: 'unsupported-version' });
  });

  it('rejects files larger than the share limit', async () => {
    await expect(createShareToken({ markdown: 'x'.repeat(200_001) }))
      .rejects.toMatchObject({ code: 'too-large' });
  });

  it('rejects envelopes with unknown flags', async () => {
    await expect(openShareToken(craftEnvelope({ flags: 0b100 })))
      .rejects.toMatchObject({ code: 'malformed' });
  });

  it('accepts the structurally valid envelope fixture', () => {
    expect(inspectShareToken(craftEnvelope())).toEqual({
      version: 1,
      passwordProtected: false,
      compressed: false,
    });
  });

  it('rejects envelopes with invalid password iteration counts', async () => {
    await expect(openShareToken(craftEnvelope({ flags: 0b1, iterations: 0 })))
      .rejects.toMatchObject({ code: 'malformed' });
    await expect(openShareToken(craftEnvelope({ flags: 0, iterations: 600_000 })))
      .rejects.toMatchObject({ code: 'malformed' });
  });

  it('rejects oversized tokens', async () => {
    await expect(openShareToken('A'.repeat(500_001))).rejects.toMatchObject({ code: 'malformed' });
  });

  it('reports when Web Crypto is unavailable', async () => {
    vi.stubGlobal('crypto', undefined);
    try {
      await expect(createShareToken({ markdown: '# No crypto' }))
        .rejects.toMatchObject({ code: 'crypto-unavailable' });
      await expect(openShareToken('not-a-real-token')).rejects.toMatchObject({ code: 'malformed' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reports when the browser cannot decompress compressed links', async () => {
    const repetitive = `# Files\n\n${'The same line over and over again. '.repeat(2000)}`;
    const { token } = await createShareToken({ markdown: repetitive });
    expect(inspectShareToken(token).compressed).toBe(true);

    vi.stubGlobal('DecompressionStream', undefined);
    try {
      await expect(openShareToken(token)).rejects.toMatchObject({ code: 'unsupported-browser' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('share URLs', () => {
  it('builds and parses a fragment-based share URL', () => {
    const token = 'abcDEF_-123';
    const url = buildShareUrl(token, 'https://prevuemd.example/editor');

    expect(url).toBe('https://prevuemd.example/editor#/share/abcDEF_-123');
    expect(parseShareHash(new URL(url).hash)).toBe(token);
    expect(isShareHash(new URL(url).hash)).toBe(true);
  });

  it('builds a URL on the current location by default', () => {
    const url = buildShareUrl('default-token');

    expect(url.startsWith(window.location.origin)).toBe(true);
    expect(url).toContain('#/share/default-token');
  });

  it('ignores non-share hashes', () => {
    expect(parseShareHash('')).toBeNull();
    expect(parseShareHash('#')).toBeNull();
    expect(parseShareHash('#/share/')).toBeNull();
    expect(parseShareHash('#section-1')).toBeNull();
    expect(isShareHash('#/share')).toBe(false);
  });
});

describe('shareErrorMessage', () => {
  it('describes common failures for users', () => {
    expect(shareErrorMessage(new ShareLinkError('expired'))).toContain('expired');
    expect(shareErrorMessage(new ShareLinkError('incorrect-password'))).toContain('incorrect');
    expect(shareErrorMessage(new ShareLinkError('crypto-unavailable'))).toContain('secure connection');
    expect(shareErrorMessage(new Error('boom'))).toContain('try again');
  });
});
