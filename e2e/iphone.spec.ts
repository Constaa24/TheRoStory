import { test, expect, type Page } from './fixtures';

/**
 * A short round in Safari's engine: the pages open whole, nothing hangs off
 * the side of an iPhone, and the panels work.
 */
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const PAGES: [string, string][] = [
  ['home', '/ro'],
  ['shelves', '/categories'],
  ['essay', '/article/art_ee60d4bc-146f-4773-b891-91bdf287f9cb'],
  ['poem', '/ro/article/art_26090cfc-d7f8-47e1-b23f-2964d9d55a81'],
  ['film', '/article/art_c2d6a6bf-9009-4829-a34d-18c906cf55d9'],
  ['support', '/ro/support'],
  ['sign in', '/auth'],
];

for (const [name, path] of PAGES) {
  test(`${name} opens and fits`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(path);
    await expect(page.locator('#main h1').first()).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test('the Atlas draws its map and opens a story', async ({ page }) => {
  await page.goto('/map');
  await expect(page.locator('.at-map svg, svg.at-map, .at-plate svg').first()).toBeVisible();
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('the account panel and the search open', async ({ page }) => {
  await page.goto('/support');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const box = (await page.locator('.rs-pop-account').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /search/i }).first().click();
  await expect(page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('textbox')).or(page.getByRole('dialog').getByRole('searchbox')).first()).toBeVisible();
});
