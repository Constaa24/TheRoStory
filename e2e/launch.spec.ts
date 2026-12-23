import { test, expect, signInAs, type Page } from './fixtures';

/** What the review before launch found (23 December 2026), so it stays found. */

/** Its page carries the longest button on the site, the one that leads to a journey on the map. */
const LAST_STOP = '/article/art_84395f52-a1dd-4744-b803-88fae159d7dd';

const tooWide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('nothing is wider than the outer screen of a folded phone', async ({ page }) => {
  await page.setViewportSize({ width: 280, height: 653 });
  for (const path of ['/', LAST_STOP, '/ro/support']) {
    await page.goto(path);
    await expect(page.locator('footer').getByRole('link').first()).toBeAttached();
    await page.waitForLoadState('networkidle');
    expect(await tooWide(page), path).toBe(0);
  }
});

test('the header fits a phone whose browser doubles the text size', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/support');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  const menu = (await page.getByRole('button', { name: 'Open menu' }).boundingBox())!;
  expect(menu.x + menu.width).toBeLessThanOrEqual(390);
  expect(await tooWide(page)).toBe(0);
});

test('a journey with long story titles is edited without the page growing wider', async ({ page, context }) => {
  await signInAs(context, 'admin');
  await page.goto('/admin?section=journeys');
  await page.getByRole('button', { name: /^Edit/ }).first().click();
  const stops = page.locator('li[data-stop]');
  await expect(stops.first()).toBeVisible();
  for (const width of [320, 390, 820, 1024, 1112, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await tooWide(page), `page at ${width}`).toBe(0);
    const box = (await stops.first().boundingBox())!;
    expect(box.x + box.width, `stop at ${width}`).toBeLessThanOrEqual(width);
  }
});

test('a search for a kind of story finds it, and counts one as one', async ({ page }) => {
  await page.route('**/rpc/search_articles', (route) => route.fulfill({ json: [] }));
  await page.route(/\/rest\/v1\/articles\?.*subtype\.eq\.poetry/, (route) => route.fulfill({
    json: [{ id: 'art_poem', title_en: 'The linden', title_ro: 'Teiul', type: 'text', subtype: 'poetry', created_at: '2026-01-01T00:00:00Z' }],
  }));
  await page.goto('/ro/support');
  await page.getByRole('button', { name: 'Caută în Arhivă' }).first().click();
  await page.getByRole('combobox').fill('poezie');
  await expect(page.getByRole('option')).toHaveText(/Teiul/);
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('1 poveste găsită');
});
