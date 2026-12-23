import { test, expect, signInAs, type Page } from './fixtures';

/** The desk with the keyboard, and what it sends when something is changed. Every write is answered here. */

/** Collects what the page tries to write to the database, and answers it. */
const writesOf = async (page: Page, answer: unknown = [{ id: 'x' }]) => {
  const sent: { method: string; path: string; body: unknown }[] = [];
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/rest/v1/', '');
    // Reading the desk's own numbers is a POST too.
    if (['GET', 'HEAD'].includes(request.method()) || path === 'rpc/desk_stats') return route.fallback();
    sent.push({ method: request.method(), path, body: request.postDataJSON() });
    return route.fulfill({ json: answer });
  });
  return sent;
};

test.beforeEach(({ context }) => signInAs(context, 'admin'));

test('a shelf can be moved twice without looking for its button again', async ({ page }) => {
  const sent = await writesOf(page);
  await page.goto('/admin?section=categories');
  const shelves = page.locator('[data-shelf]');
  await expect(shelves).not.toHaveCount(0);
  const id = await shelves.first().getAttribute('data-shelf');
  const down = page.locator(`[data-shelf="${id}"] [data-move="1"]`);
  await down.focus();
  for (const place of [1, 2]) {
    await page.keyboard.press('Enter');
    await expect(shelves.nth(place)).toHaveAttribute('data-shelf', id!);
    await expect(down).toBeFocused();
    await expect.poll(() => sent.length).toBe(place);
    await expect(down).not.toHaveAttribute('aria-disabled', 'true');
  }
});

test('a new shelf gets its address from its name and goes last', async ({ page }) => {
  const sent = await writesOf(page);
  await page.goto('/admin?section=categories');
  await page.getByLabel('Name (English)').fill('Old Maps & Atlases');
  await expect(page.getByLabel('Address on the site')).toHaveValue('old-maps-atlases');
  await page.getByRole('button', { name: 'Add shelf' }).click();
  await expect(page.getByRole('alert')).toHaveText('Fill in both names and the address.');
  expect(sent).toHaveLength(0);

  await page.getByLabel('Name (Romanian)').fill('Hărți vechi');
  await page.getByRole('button', { name: 'Add shelf' }).click();
  await expect(page.getByText('Shelf added.')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ method: 'POST', path: 'categories' });
  expect(JSON.stringify(sent[0].body)).toContain('"name_ro":"Hărți vechi"');
  await expect(page.getByLabel('Name (English)')).toHaveValue('');
});

test('a note that is hidden hands the keyboard to the next one', async ({ page }) => {
  const note = (id: string) => ({
    id, article_id: 'art_1773529789630', user_id: id, content: `Note ${id}`, created_at: '2026-12-01T10:00:00Z',
    display_name: `Reader ${id}`, avatar_url: null, hidden_at: null, articles: { title_en: 'A story', title_ro: 'O poveste' },
  });
  const notes = [note('one'), note('two'), note('three')];
  await page.route('**/rest/v1/comments?*', async (route) => {
    if (route.request().method() !== 'GET') { notes.splice(0, 1); return route.fulfill({ json: [{ id: 'one' }] }); }
    return route.fulfill({ json: notes });
  });
  await page.route('**/rest/v1/comment_flags?*', (route) => route.fulfill({ json: [] }));
  await page.goto('/admin?section=comments');
  await page.locator('[data-note="one"]').getByRole('button', { name: 'Hide' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-note="one"]')).toHaveCount(0);
  await expect(page.locator('[data-note="two"]').getByRole('button').first()).toBeFocused();
});

test('a question gives the keyboard back to the button that asked it', async ({ page }) => {
  await page.goto('/admin?section=journeys');
  const ask = page.getByRole('button', { name: /^Delete / }).first();
  await ask.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeHidden();
  await expect(ask).toBeFocused();
});
