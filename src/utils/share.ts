const SHARE_VERSION = 1;
const PASSWORD_FLAG = 0b1;
const COMPRESSED_FLAG = 0b10;
const KNOWN_FLAGS = PASSWORD_FLAG | COMPRESSED_FLAG;

const HEADER_LENGTH = 34;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const KEY_LENGTH = 32;
const TAG_LENGTH = 16;
const AAD_LENGTH = 6;

const PBKDF2_ITERATIONS = 600_000;
const MIN_PBKDF2_ITERATIONS = 100_000;
const MAX_PBKDF2_ITERATIONS = 1_000_000;

const MAX_MARKDOWN_LENGTH = 200_000;
const MAX_TOKEN_LENGTH = 500_000;
const MAX_PLAINTEXT_BYTES = 4_000_000;
const MAX_TITLE_LENGTH = 120;
const MAX_TITLE_SOURCE_LENGTH = 400;

const SHARE_HASH_PREFIX = '/share/';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Expiry choices offered by the sharing dialog.
 */
export type ShareExpiryOption = '1h' | '1d' | '7d' | '30d' | 'never';

export interface ShareExpiryDefinition {
  value: ShareExpiryOption;
  label: string;
  durationMs: number | null;
}

export const SHARE_EXPIRY_OPTIONS: readonly ShareExpiryDefinition[] = [
  { value: '1h', label: '1 hour', durationMs: HOUR },
  { value: '1d', label: '24 hours', durationMs: DAY },
  { value: '7d', label: '7 days', durationMs: 7 * DAY },
  { value: '30d', label: '30 days', durationMs: 30 * DAY },
  { value: 'never', label: 'Never', durationMs: null },
];

export type ShareErrorCode =
  | 'malformed'
  | 'unsupported-version'
  | 'unsupported-browser'
  | 'crypto-unavailable'
  | 'password-required'
  | 'incorrect-password'
  | 'corrupt'
  | 'expired'
  | 'too-large';

/**
 * Machine-readable failure raised while creating or opening a share link.
 */
export class ShareLinkError extends Error {
  readonly code: ShareErrorCode;
  readonly info: ShareTokenInfo | undefined;
  readonly expiresAt: number | null | undefined;

  constructor(
    code: ShareErrorCode,
    details: { message?: string; info?: ShareTokenInfo; expiresAt?: number | null } = {}
  ) {
    super(details.message ?? code);
    this.name = 'ShareLinkError';
    this.code = code;
    this.info = details.info;
    this.expiresAt = details.expiresAt;
  }
}

export interface ShareTokenInfo {
  version: number;
  passwordProtected: boolean;
  compressed: boolean;
}

export interface SharePayload {
  v: number;
  title: string;
  markdown: string;
  createdAt: number;
  expiresAt: number | null;
}

export interface CreateShareInput {
  markdown: string;
  title?: string;
  expiresAt?: number | null;
  password?: string;
  now?: number;
}

export interface CreatedShareLink {
  token: string;
  expiresAt: number | null;
  passwordProtected: boolean;
}

export interface OpenShareOptions {
  password?: string;
  now?: number;
}

interface ShareEnvelope {
  info: ShareTokenInfo;
  iterations: number;
  salt: Uint8Array;
  iv: Uint8Array;
  key: Uint8Array | null;
  ciphertext: Uint8Array;
  additionalData: Uint8Array;
}

/**
 * Returns the message shown to users for a share failure.
 */
export function shareErrorMessage(error: unknown): string {
  if (!(error instanceof ShareLinkError)) {
    return 'Something went wrong while handling the share link. Please try again.';
  }

  switch (error.code) {
    case 'malformed':
    case 'corrupt':
      return 'This share link is invalid or damaged. Ask the sender for a new link.';
    case 'unsupported-version':
      return 'This share link was created by a newer version of PrevueMD.';
    case 'unsupported-browser':
      return 'This browser cannot open compressed share links. Try a newer browser.';
    case 'crypto-unavailable':
      return 'Secure sharing needs a modern browser and a secure connection (HTTPS or localhost).';
    case 'password-required':
      return 'This file is password protected.';
    case 'incorrect-password':
      return 'That password is incorrect. Try again.';
    case 'expired':
      return 'This share link has expired.';
    case 'too-large':
      return 'This file is too large to fit in a share link. Try sharing a smaller document.';
    default:
      return 'Something went wrong while handling the share link. Please try again.';
  }
}

/**
 * Converts an expiry option into an absolute timestamp, or `null` for links
 * that never expire.
 */
export function shareExpiryToTimestamp(
  option: ShareExpiryOption,
  now: number = Date.now()
): number | null {
  const definition = SHARE_EXPIRY_OPTIONS.find((entry) => entry.value === option);
  if (!definition) throw new ShareLinkError('malformed', { message: `Unknown expiry option: ${option}` });

  return definition.durationMs === null ? null : now + definition.durationMs;
}

/**
 * Produces a short, human-readable countdown for a share link.
 */
export function formatShareExpiry(expiresAt: number | null, now: number = Date.now()): string {
  if (expiresAt === null) return 'No expiry';

  const remaining = expiresAt - now;
  if (remaining <= 0) return 'Expired';
  if (remaining < MINUTE) return 'Expires in less than a minute';

  if (remaining < HOUR) {
    const minutes = Math.ceil(remaining / MINUTE);
    return `Expires in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  }

  if (remaining < DAY) {
    const hours = Math.ceil(remaining / HOUR);
    return `Expires in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }

  const days = Math.ceil(remaining / DAY);
  return `Expires in ${days} ${days === 1 ? 'day' : 'days'}`;
}

/**
 * Derives a file title from the first Markdown heading, or from the first
 * non-empty line when the document has no heading.
 */
export function extractShareTitle(markdown: string): string {
  const headingMatch = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m.exec(markdown);
  const firstLine = markdown
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  const titleSource = headingMatch?.[1] ?? firstLine ?? '';
  let candidate = titleSource.slice(0, MAX_TITLE_SOURCE_LENGTH);

  if (titleSource.length > MAX_TITLE_SOURCE_LENGTH) {
    candidate = trimIncompleteMarkdownLink(candidate);
  }

  const cleaned = candidate
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length === 0) return 'Untitled file';
  return cleaned.length > MAX_TITLE_LENGTH ? `${cleaned.slice(0, MAX_TITLE_LENGTH - 1)}…` : cleaned;
}

function trimIncompleteMarkdownLink(value: string): string {
  const urlStart = value.lastIndexOf('](');

  if (urlStart !== -1) {
    const hasUrlEnd = value.indexOf(')', urlStart + 2) !== -1;
    if (hasUrlEnd) return value;

    const openIndex = value.lastIndexOf('[', urlStart);
    if (openIndex === -1) return value;

    return `${value.slice(0, openIndex)}${value.slice(openIndex + 1, urlStart)}`;
  }

  const openIndex = value.lastIndexOf('[');
  if (openIndex === -1) return value;

  const closeIndex = value.indexOf(']', openIndex + 1);
  if (closeIndex !== -1) return value;

  return value.slice(0, openIndex);
}

/**
 * Builds a share URL whose fragment carries the encrypted file. The fragment
 * is never sent to a server.
 */
export function buildShareUrl(token: string, baseUrl?: string): string {
  if (!token) throw new ShareLinkError('malformed', { message: 'A share token is required.' });

  const fallbackBase = typeof window === 'undefined'
    ? 'http://localhost/'
    : `${window.location.origin}${window.location.pathname}`;
  const url = new URL(baseUrl ?? fallbackBase);
  url.hash = `${SHARE_HASH_PREFIX}${token}`;
  return url.toString();
}

/**
 * Extracts the share token from a location hash, or returns `null` when the
 * hash is not a share link.
 */
export function parseShareHash(hash: string): string | null {
  const normalized = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!normalized.startsWith(SHARE_HASH_PREFIX)) return null;

  const token = normalized.slice(SHARE_HASH_PREFIX.length);
  return token.length > 0 ? token : null;
}

/**
 * Returns whether the location hash points at a shared file.
 */
export function isShareHash(hash: string): boolean {
  return parseShareHash(hash) !== null;
}

/**
 * Reads the unauthenticated envelope metadata of a share token without
 * decrypting it.
 */
export function inspectShareToken(token: string): ShareTokenInfo {
  return readEnvelope(token).info;
}

/**
 * Encrypts a file into a self-contained share token. The payload includes the
 * expiry timestamp and is authenticated, so the expiry cannot be extended
 * without breaking decryption.
 */
export async function createShareToken(input: CreateShareInput): Promise<CreatedShareLink> {
  const markdown = input.markdown;
  if (markdown.length > MAX_MARKDOWN_LENGTH) {
    throw new ShareLinkError('too-large');
  }

  const now = input.now ?? Date.now();
  const expiresAt = input.expiresAt ?? null;
  const password = input.password && input.password.length > 0 ? input.password : null;
  const payload: SharePayload = {
    v: SHARE_VERSION,
    title: extractShareTitle(input.title ?? markdown),
    markdown,
    createdAt: now,
    expiresAt,
  };

  const subtle = getSubtle();
  const plaintext = encodeJson(payload);
  const { bytes, compressed } = await compressBytes(plaintext);

  const salt = randomBytes(SALT_LENGTH);
  const iv = randomBytes(IV_LENGTH);
  const iterations = password === null ? 0 : PBKDF2_ITERATIONS;
  const keyBytes = password === null ? randomBytes(KEY_LENGTH) : null;
  const flags = (password === null ? 0 : PASSWORD_FLAG) | (compressed ? COMPRESSED_FLAG : 0);
  const additionalData = new Uint8Array(AAD_LENGTH);

  additionalData[0] = SHARE_VERSION;
  additionalData[1] = flags;
  writeUint32(additionalData, 2, iterations);

  const header = new Uint8Array(HEADER_LENGTH);
  header.set(additionalData, 0);
  header.set(salt, 6);
  header.set(iv, 22);

  const cryptoKey = keyBytes === null
    ? await derivePasswordKey(subtle, password!, salt, iterations, ['encrypt'])
    : await importAesKey(subtle, keyBytes, ['encrypt']);

  const ciphertext = new Uint8Array(await subtle.encrypt(
    { name: 'AES-GCM', iv: asBufferSource(iv), additionalData: asBufferSource(additionalData) },
    cryptoKey,
    asBufferSource(bytes)
  ));

  const envelope = new Uint8Array(HEADER_LENGTH + (keyBytes?.length ?? 0) + ciphertext.length);
  envelope.set(header, 0);

  let offset = HEADER_LENGTH;
  if (keyBytes !== null) {
    envelope.set(keyBytes, offset);
    offset += keyBytes.length;
  }
  envelope.set(ciphertext, offset);

  const token = bytesToBase64Url(envelope);
  if (token.length > MAX_TOKEN_LENGTH) {
    throw new ShareLinkError('too-large');
  }

  return { token, expiresAt, passwordProtected: password !== null };
}

/**
 * Decrypts and validates a share token. Expired links are rejected before any
 * content is returned to the caller.
 */
export async function openShareToken(
  token: string,
  options: OpenShareOptions = {}
): Promise<SharePayload> {
  const envelope = readEnvelope(token);

  if (envelope.info.passwordProtected && !options.password) {
    throw new ShareLinkError('password-required', { info: envelope.info });
  }

  const subtle = getSubtle();
  const cryptoKey = envelope.info.passwordProtected
    ? await derivePasswordKey(
      subtle,
      options.password!,
      envelope.salt,
      envelope.iterations,
      ['decrypt']
    )
    : await importAesKey(subtle, envelope.key!, ['decrypt']);

  let plaintext: Uint8Array;
  try {
    plaintext = new Uint8Array(await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: asBufferSource(envelope.iv),
        additionalData: asBufferSource(envelope.additionalData),
      },
      cryptoKey,
      asBufferSource(envelope.ciphertext)
    ));
  } catch {
    throw new ShareLinkError(
      envelope.info.passwordProtected ? 'incorrect-password' : 'corrupt',
      { info: envelope.info }
    );
  }

  const decompressed = envelope.info.compressed ? await decompressBytes(plaintext) : plaintext;
  const payload = parsePayload(decodeUtf8(decompressed));
  const now = options.now ?? Date.now();

  if (payload.expiresAt !== null && now >= payload.expiresAt) {
    throw new ShareLinkError('expired', { info: envelope.info, expiresAt: payload.expiresAt });
  }

  return payload;
}

function readEnvelope(token: string): ShareEnvelope {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    throw new ShareLinkError('malformed');
  }

  const bytes = base64UrlToBytes(token);
  if (bytes.length < HEADER_LENGTH + TAG_LENGTH) {
    throw new ShareLinkError('malformed');
  }

  const version = bytes[0];
  const flags = bytes[1];

  if (version !== SHARE_VERSION) {
    throw new ShareLinkError('unsupported-version');
  }
  if ((flags & ~KNOWN_FLAGS) !== 0) {
    throw new ShareLinkError('malformed');
  }

  const passwordProtected = (flags & PASSWORD_FLAG) !== 0;
  const compressed = (flags & COMPRESSED_FLAG) !== 0;
  const iterations = readUint32(bytes, 2);

  if (passwordProtected) {
    if (iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
      throw new ShareLinkError('malformed');
    }
  } else if (iterations !== 0) {
    throw new ShareLinkError('malformed');
  }

  const salt = bytes.slice(6, 6 + SALT_LENGTH);
  const iv = bytes.slice(6 + SALT_LENGTH, 6 + SALT_LENGTH + IV_LENGTH);
  const keyOffset = HEADER_LENGTH;
  const cipherOffset = passwordProtected ? HEADER_LENGTH : HEADER_LENGTH + KEY_LENGTH;

  if (bytes.length < cipherOffset + TAG_LENGTH) {
    throw new ShareLinkError('malformed');
  }

  const key = passwordProtected ? null : bytes.slice(keyOffset, keyOffset + KEY_LENGTH);
  const ciphertext = bytes.slice(cipherOffset);
  const info: ShareTokenInfo = { version, passwordProtected, compressed };

  return {
    info,
    iterations,
    salt,
    iv,
    key,
    ciphertext,
    additionalData: bytes.slice(0, AAD_LENGTH),
  };
}

function parsePayload(json: string): SharePayload {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new ShareLinkError('corrupt');
  }

  if (typeof value !== 'object' || value === null) {
    throw new ShareLinkError('corrupt');
  }

  const candidate = value as Record<string, unknown>;
  if (candidate.v !== SHARE_VERSION) {
    throw new ShareLinkError('unsupported-version');
  }
  if (
    typeof candidate.title !== 'string'
    || typeof candidate.markdown !== 'string'
    || typeof candidate.createdAt !== 'number'
    || !Number.isFinite(candidate.createdAt)
    || !(candidate.expiresAt === null
      || (typeof candidate.expiresAt === 'number' && Number.isFinite(candidate.expiresAt)))
  ) {
    throw new ShareLinkError('corrupt');
  }

  return {
    v: SHARE_VERSION,
    title: candidate.title,
    markdown: candidate.markdown,
    createdAt: candidate.createdAt,
    expiresAt: candidate.expiresAt as number | null,
  };
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new ShareLinkError('crypto-unavailable');
  }
  return subtle;
}

function randomBytes(length: number): Uint8Array {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) {
    throw new ShareLinkError('crypto-unavailable');
  }

  const bytes = new Uint8Array(length);
  cryptoApi.getRandomValues(bytes);
  return bytes;
}

function importAesKey(
  subtle: SubtleCrypto,
  keyBytes: Uint8Array,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  return subtle.importKey('raw', asBufferSource(keyBytes), { name: 'AES-GCM' }, false, usages);
}

function derivePasswordKey(
  subtle: SubtleCrypto,
  password: string,
  salt: Uint8Array,
  iterations: number,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  return subtle
    .importKey(
      'raw',
      asBufferSource(new TextEncoder().encode(password)),
      'PBKDF2',
      false,
      ['deriveKey']
    )
    .then((baseKey) => subtle.deriveKey(
      { name: 'PBKDF2', salt: asBufferSource(salt), iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      usages
    ));
}

async function compressBytes(bytes: Uint8Array): Promise<{ bytes: Uint8Array; compressed: boolean }> {
  if (typeof CompressionStream === 'undefined') {
    return { bytes, compressed: false };
  }

  try {
    const compressed = await collectStream(
      bytesToStream(bytes).pipeThrough(
        new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>
      ),
      MAX_PLAINTEXT_BYTES
    );
    return compressed.length < bytes.length
      ? { bytes: compressed, compressed: true }
      : { bytes, compressed: false };
  } catch {
    return { bytes, compressed: false };
  }
}

async function decompressBytes(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new ShareLinkError('unsupported-browser');
  }

  return collectStream(
    bytesToStream(bytes).pipeThrough(
      new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>
    ),
    MAX_PLAINTEXT_BYTES
  );
}

function asBufferSource(bytes: Uint8Array): BufferSource {
  return bytes as unknown as BufferSource;
}

function bytesToStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function collectStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new ShareLinkError('too-large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return concatBytes(chunks, total);
}

function concatBytes(chunks: Uint8Array[], total: number): Uint8Array {
  const result = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return result;
}

function encodeJson(payload: SharePayload): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(payload));
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ShareLinkError('corrupt');
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    throw new ShareLinkError('malformed');
  }

  let binary: string;
  try {
    binary = atob(value.replaceAll('-', '+').replaceAll('_', '/').padEnd(
      value.length + (4 - (value.length % 4)) % 4,
      '='
    ));
  } catch {
    throw new ShareLinkError('malformed');
  }

  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function writeUint32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function readUint32(source: Uint8Array, offset: number): number {
  return ((source[offset] << 24)
    | (source[offset + 1] << 16)
    | (source[offset + 2] << 8)
    | source[offset + 3]) >>> 0;
}

export { MAX_MARKDOWN_LENGTH, PBKDF2_ITERATIONS, SHARE_VERSION };
