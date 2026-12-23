import { test, expect } from './fixtures';

/**
 * A visitor who opens the site in the seconds an update takes to go out can
 * be told that its main file doesn't exist. The page stayed empty.
 */
const MAIN = /\/assets\/index-[^/]+\.js$/;
test.use({ serviceWorkers: 'block' });

test('a page whose main file was missing for a moment opens by itself', async ({ page }) => {
  let asked = 0;
  await page.route(MAIN, (route) => (asked++ ? route.fallback() : route.fulfill({ status: 404, body: '' })));
  await page.goto('/support');
  await expect(page.locator('main h1')).toBeVisible({ timeout: 15_000 });
});

test('an old page that names files no longer there gives way to the new one', async ({ page }) => {
  let opened = 0;
  await page.route('**/support', async (route) => {
    if (opened++) return route.fallback();
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()).replace(/\/assets\/index-[^/"]+\.js/, '/assets/index-0ld.js') });
  });
  await page.route('**/assets/index-0ld.js', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/support');
  await expect(page.locator('main h1')).toBeVisible({ timeout: 15_000 });
  expect(opened).toBe(2);
});

test('a main file that stays missing never sets the page reloading in circles', async ({ page }) => {
  let opened = 0;
  page.on('request', (request) => { if (request.isNavigationRequest()) opened++; });
  await page.route(MAIN, (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/support');
  await page.waitForTimeout(9_000);
  expect(opened).toBe(1);
});

test('the new page is opened only once its own files are there', async ({ page }) => {
  let opened = 0;
  let ready = false;
  await page.route('**/support', async (route) => {
    if (opened++) return route.fallback();
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()).replace(/\/assets\/index-[^/"]+\.js/, '/assets/index-0ld.js') });
  });
  await page.route(MAIN, (route) => (ready && !route.request().url().includes('0ld') ? route.fallback() : route.fulfill({ status: 404, body: '' })));
  await page.goto('/support');
  await page.waitForTimeout(4_000);
  expect(opened).toBe(1);
  ready = true;
  await expect(page.locator('main h1')).toBeVisible({ timeout: 8_000 });
  expect(opened).toBe(2);
});
