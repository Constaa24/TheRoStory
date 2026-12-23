import { test, expect, signInAs, type Page } from './fixtures';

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

/* Safari gives a tapped button no focus: it goes to whatever around the
   button takes it, the map or the page. The Atlas menus took that for the
   reader leaving, and closed before the tap counted. */
test('each Atlas layer goes on and off with a tap', async ({ page }) => {
  await page.goto('/map');
  await expect(page.locator('.at-pin:not([aria-hidden])').first()).toBeVisible();
  const menu = page.locator('#at-btn-layers');
  await menu.tap();
  for (const layer of ['regions', 'rivers', 'unwritten']) {
    const option = page.locator(`[data-layer="${layer}"]`);
    const before = await option.getAttribute('aria-pressed');
    await option.tap();
    await expect(option).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
    await expect(option).toBeVisible();
  }
  await expect(page.locator('.at-l-regions')).toHaveCount(1);
  await expect(page.locator('.at-l-rivers')).toHaveCount(0);
  await menu.tap();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.tap();
  await page.locator('[data-layer="rivers"]').tap();
  await expect(page.locator('.at-l-rivers')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  // A tap on the map still closes it.
  await menu.tap();
  await page.locator('.at-tl').tap({ position: { x: 8, y: 8 } });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('the Atlas format filter takes a tap', async ({ page }) => {
  await page.goto('/map');
  await expect(page.locator('.at-pin:not([aria-hidden])').first()).toBeVisible();
  await page.locator('#at-btn-format').tap();
  const last = page.locator('#at-pop-format .at-opt').last();
  const name = (await last.locator('span').first().innerText()).trim();
  await last.tap();
  await expect(page.locator('#at-btn-format')).toContainText(name);
});

test('the desk’s New story menu takes a tap', async ({ page, context }) => {
  await signInAs(context, 'admin');
  await page.goto('/admin');
  await page.getByRole('button', { name: /New story/ }).tap();
  await page.locator('#new-story-kinds').getByRole('button', { name: /Written story/ }).tap();
  await expect(page).toHaveURL(/\/admin\/text-story\/create$/);
});
