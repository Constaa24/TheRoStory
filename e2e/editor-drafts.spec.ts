import { test, expect, signInAs, type Page } from './fixtures';

/**
 * The story editors' Preview and the unsaved copy kept in the browser, as an
 * editor. The session is a stand-in (Supabase Auth and the role are answered
 * here), the shelves are read from the real archive as a visitor, and
 * anything that would write is answered here instead: these tests never
 * change the database.
 */
const kept = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('rostory_story_draft:')).length);

/** Leaving with unsaved changes asks first; these tests mean to leave. */
const reloadAnyway = async (page: Page) => {
  page.once('dialog', (d) => d.accept());
  await page.reload();
};

test.beforeEach(async ({ context }) => {
  await signInAs(context, 'admin');
});

test('Preview shows the story as readers will, and follows the editor', async ({ context, page }) => {
  await page.goto('/admin/text-story/create');
  const title = page.getByLabel('Title (English)');
  await title.fill('A preview of salt');

  const [preview] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: /^Preview/ }).click(),
  ]);
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText(/A preview of salt/);
  const bar = preview.getByRole('region', { name: 'Preview' });
  await expect(bar).toContainText('A draft');
  await expect(bar).toContainText('with your unsaved changes');
  // Nothing on it acts on the story: it isn't saved, or even made, yet.
  await expect(preview.getByRole('button', { name: /Save to your shelf/ })).toBeDisabled();

  await title.fill('A preview of salt and storms');
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText(/salt and storms/);

  // With the editor gone, the preview keeps its last version and says so.
  page.once('dialog', (d) => d.accept());
  await page.goto('/admin');
  await expect(bar).toContainText('The editor is closed');
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText(/salt and storms/);
});

test('unsaved work survives a reload and can be restored', async ({ page }) => {
  await page.goto('/admin/text-story/create');
  const title = page.getByLabel('Title (English)');
  await title.fill('Kept in this browser');
  await expect.poll(() => kept(page)).toBe(1);

  await reloadAnyway(page);
  const offer = page.getByRole('region', { name: 'Unsaved changes' });
  await expect(offer).toBeVisible();
  await expect(title).toHaveValue('');
  await page.getByRole('button', { name: 'Restore them' }).click();
  await expect(title).toHaveValue('Kept in this browser');
  await expect(offer).toHaveCount(0);
});

test('a discarded copy is gone for good', async ({ page }) => {
  await page.goto('/admin/text-story/create');
  await page.getByLabel('Title (English)').fill('Not wanted');
  await expect.poll(() => kept(page)).toBe(1);

  await reloadAnyway(page);
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  expect(await kept(page)).toBe(0);

  await page.reload();
  await expect(page.getByLabel('Title (English)')).toHaveValue('');
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0);
});

test('two new stories in two tabs keep a copy each', async ({ context, page }) => {
  const title = (p: Page) => p.getByLabel('Title (English)');
  const second = await context.newPage();
  await page.goto('/admin/text-story/create');
  await title(page).fill('First tab');
  await expect.poll(() => kept(page)).toBe(1);

  // The first tab's story is open there, so it isn't offered here.
  await second.goto('/admin/text-story/create');
  await title(second).fill('Second tab');
  await expect.poll(() => kept(second)).toBe(2);
  await expect(second.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0);

  // Each preview shows its own tab's story.
  const [preview] = await Promise.all([context.waitForEvent('page'), second.getByRole('link', { name: /^Preview/ }).click()]);
  await expect(preview.getByRole('heading', { level: 1 })).toContainText('Second tab');
  await preview.close();

  // Closed, both come back, one at a time.
  await page.close();
  await second.close();
  const found: string[] = [];
  for (let i = 0; i < 2; i++) {
    const again = await context.newPage();
    await again.goto('/admin/text-story/create');
    await again.getByRole('button', { name: 'Restore them' }).click();
    found.push(await title(again).inputValue());
  }
  expect(found.sort()).toEqual(['First tab', 'Second tab']);
});
