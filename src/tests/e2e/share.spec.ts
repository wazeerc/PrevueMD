import { expect, test, type Page } from '@playwright/test';

const DEFAULT_MARKDOWN = [
  '# Shared roadmap',
  '',
  '- Encrypted link',
  '- Expiry enforced',
  '',
  '**Bold** content that only the link holder can read.',
].join('\n');

interface ShareOptions {
  markdown?: string;
  expiryLabel?: string;
  password?: string;
}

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

async function createShareLink(page: Page, options: ShareOptions = {}): Promise<string> {
  await page.goto('/');
  await page.locator('textarea').fill(options.markdown ?? DEFAULT_MARKDOWN);
  await page.getByRole('button', { name: 'Share file' }).click();

  const dialog = page.getByRole('dialog', { name: 'Share securely' });
  await expect(dialog).toBeVisible();

  const linkInput = dialog.locator('#share-link');
  await expect(linkInput).toHaveValue(/#\/share\//, { timeout: 15_000 });
  const initialLink = await linkInput.inputValue();

  if (options.expiryLabel) {
    await dialog.getByLabel('Link expires').selectOption({ label: options.expiryLabel });
  }

  if (options.password) {
    await dialog.locator('input[type="checkbox"]').check();
    await dialog.locator('#share-password').fill(options.password);
    await dialog.locator('#share-password-confirm').fill(options.password);
  }

  if (options.expiryLabel || options.password) {
    await expect.poll(async () => linkInput.inputValue(), { timeout: 20_000 }).not.toBe(initialLink);
    await expect(dialog.getByText('Updating link…')).toHaveCount(0);
  }

  const link = await linkInput.inputValue();
  expect(link).toContain('#/share/');
  return link;
}

test('share button is disabled until there is content', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('button', { name: 'Share file' })).toBeDisabled();

  await page.locator('textarea').fill('# Ready');
  await expect(page.getByRole('button', { name: 'Share file' })).toBeEnabled();
});

test('creates an encrypted link that opens as read-only shared file', async ({ page, context }) => {
  const link = await createShareLink(page);

  const viewer = await context.newPage();
  await viewer.goto(link);

  await expect(viewer.getByRole('heading', { name: 'Shared roadmap' })).toBeVisible();
  await expect(viewer.getByText('Encrypted link')).toBeVisible();
  await expect(viewer.getByText('Shared file')).toBeVisible();
  await expect(viewer.getByText(/Expires in 7 days/)).toBeVisible();
  await expect(viewer.locator('textarea')).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: 'Open in editor' })).toBeVisible();
});

test('password-protected links require the correct password', async ({ page, context }) => {
  const password = 'correct-horse-1';
  const link = await createShareLink(page, { password });

  const viewer = await context.newPage();
  await viewer.goto(link);

  await expect(viewer.getByRole('heading', { name: 'Password required' })).toBeVisible();
  await expect(viewer.getByText('Shared roadmap')).toHaveCount(0);

  await viewer.getByLabel('Password', { exact: true }).fill('wrong-password');
  await viewer.getByRole('button', { name: 'Unlock file' }).click();
  await expect(viewer.getByRole('alert')).toContainText('incorrect');

  await viewer.getByLabel('Password', { exact: true }).fill(password);
  await viewer.getByRole('button', { name: 'Unlock file' }).click();

  await expect(viewer.getByRole('heading', { name: 'Shared roadmap' })).toBeVisible();
  await expect(viewer.getByText('Password protected')).toBeVisible();
});

test('expired links refuse to reveal the file', async ({ page, context }) => {
  const link = await createShareLink(page, { expiryLabel: '1 hour' });

  const viewer = await context.newPage();
  await viewer.addInitScript(() => {
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + 2 * 60 * 60 * 1000;
  });
  await viewer.goto(link);

  await expect(viewer.getByRole('heading', { name: 'This share link has expired' })).toBeVisible();
  await expect(viewer.getByRole('heading', { name: 'Shared roadmap' })).toHaveCount(0);
  await expect(viewer.locator('article')).toHaveCount(0);
});

test('damaged links show a helpful error instead of content', async ({ page, context }) => {
  const link = await createShareLink(page);
  const damaged = link.replace(/#\/share\/(.+)$/, (_match, token: string) => `#/share/${tamperWithToken(token)}`);

  const viewer = await context.newPage();
  await viewer.goto(damaged);

  await expect(viewer.getByRole('heading', { name: "This link can't be opened" })).toBeVisible();
  await expect(viewer.getByText('invalid or damaged')).toBeVisible();
  await expect(viewer.getByRole('heading', { name: 'Shared roadmap' })).toHaveCount(0);
});

test('in-file anchor links stay inside the shared view', async ({ page, context }) => {
  const markdown = [
    '# Contents',
    '',
    '[Jump to goals](#goals)',
    '[Broken anchor](#missing)',
    '',
    '## Goals',
    '',
    'Goal body.',
  ].join('\n');
  const link = await createShareLink(page, { markdown });

  const viewer = await context.newPage();
  await viewer.goto(link);
  await viewer.getByRole('link', { name: 'Jump to goals' }).click();

  expect(viewer.url()).toContain('#/share/');
  await expect(viewer.getByRole('button', { name: 'Open in editor' })).toBeVisible();

  await viewer.getByRole('link', { name: 'Broken anchor' }).click();

  expect(viewer.url()).toContain('#/share/');
  await expect(viewer.getByRole('button', { name: 'Open in editor' })).toBeVisible();
  await expect(viewer.locator('textarea')).toHaveCount(0);
});

test('remote images stay blocked until the reader opts in', async ({ page, context }) => {
  const imageUrl = 'http://localhost:5173/og-image.png';
  const link = await createShareLink(page, {
    markdown: `# Privacy first\n\n![Screenshot](${imageUrl})`,
  });

  const viewer = await context.newPage();
  await viewer.goto(link);

  await expect(viewer.getByText('1 remote image was blocked')).toBeVisible();
  await expect(viewer.locator('article img')).toHaveCount(0);

  await viewer.getByRole('button', { name: 'Load remote images' }).click();

  await expect(viewer.locator('article img')).toHaveAttribute('src', imageUrl);
  await expect(viewer.getByText('remote image was blocked')).toHaveCount(0);
});

test('continues in the editor without caching the shared file or overwriting the existing draft', async ({ page, browser }) => {
  const link = await createShareLink(page);
  const viewerContext = await browser.newContext();

  await viewerContext.addInitScript(() => {
    localStorage.setItem('prevue-md:draft', JSON.stringify({
      markdown: '# Original draft',
      savedAt: Date.now(),
    }));
  });

  const viewer = await viewerContext.newPage();

  try {
    await viewer.goto(link);
    await expect(viewer.getByRole('heading', { name: 'Shared roadmap' })).toBeVisible();

    await viewer.getByRole('button', { name: 'Open in editor' }).click();

    await expect(viewer.locator('textarea')).toHaveValue(DEFAULT_MARKDOWN);
    await expect(viewer.locator('.prose-markdown').first()).toContainText('Shared roadmap');
    expect(viewer.url()).not.toContain('#/share/');

    await viewer.locator('textarea').fill('# Edited shared file');
    await viewer.waitForTimeout(1300);

    const cachedDraft = await viewer.evaluate(() => localStorage.getItem('prevue-md:draft'));
    expect(cachedDraft).not.toBeNull();
    expect(JSON.parse(cachedDraft as string).markdown).toBe('# Original draft');
    expect(cachedDraft).not.toContain('Edited shared file');
  } finally {
    await viewerContext.close();
  }
});
