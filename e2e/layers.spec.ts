import { test, expect, signInAs, type Page } from './fixtures';
import type { Locator } from '@playwright/test';

/** What floats over the page: in the right order, and all of it on the screen. */

const STORY = '/article/art_1773529789630';

/** Whether a press at the middle of `target` lands on it. */
const canBePressed = (target: Locator) => target.evaluate((node) => {
  const box = node.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return !!hit && node.contains(hit);
});

const toTop = (page: Page) => page.getByRole('button', { name: 'Scroll to top', includeHidden: true });

/** Down the page, until the button that leads back up is there: while it is still being built it is too short. */
const scrollDown = (page: Page) => expect(async () => {
  await page.evaluate(() => window.scrollTo({ top: 1200, behavior: 'instant' }));
  await expect(toTop(page)).toBeVisible({ timeout: 500 });
  expect(await canBePressed(toTop(page))).toBe(true);
}).toPass();

test.describe('nothing lies over what was opened last', () => {
  test('the search', async ({ page }) => {
    await page.goto('/support');
    await scrollDown(page);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect.poll(() => canBePressed(toTop(page))).toBe(false);
  });

  test('the phone menu', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phones only');
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto('/support');
    await scrollDown(page);
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.locator('#site-menu')).toBeVisible();
    await expect.poll(() => canBePressed(toTop(page))).toBe(false);
  });

  test('a question', async ({ page, context }) => {
    await signInAs(context, 'admin');
    await page.goto('/admin/text-story/create');
    await page.getByLabel('Title (English)').fill('A title');
    await scrollDown(page);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    const question = page.getByRole('alertdialog');
    await expect(question).toBeVisible();
    // An open question switches presses off for all the rest, which would hide what still lies over it.
    await page.addStyleTag({ content: 'body { pointer-events: auto !important }' });
    expect(await canBePressed(toTop(page))).toBe(false);
    expect(await canBePressed(page.locator('header.ed-nav'))).toBe(false);
    for (const answer of await question.getByRole('button').all()) expect(await canBePressed(answer)).toBe(true);
  });
});

test.describe('the search on a short screen', () => {
  const search = async (page: Page) => {
    await page.goto('/support');
    await page.getByRole('button', { name: 'Search the archive' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.type('Romania');
    const results = page.getByRole('option');
    await expect(results.nth(3)).toBeAttached();
    return results;
  };
  const foot = (page: Page) => page.locator('.rs-search').evaluate((panel) => panel.getBoundingClientRect().bottom);

  test('fits, and its last result can be reached', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    const results = await search(page);
    expect(await foot(page)).toBeLessThanOrEqual(390);
    await results.last().scrollIntoViewIfNeeded();
    expect(await canBePressed(results.last())).toBe(true);
  });

  test('stays above an on-screen keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await search(page);
    // A phone's keyboard makes the part of the page on show shorter, not the page.
    await page.evaluate(() => {
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => 420 });
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });
    await expect.poll(() => foot(page)).toBeLessThanOrEqual(420);
  });
});

test('a long web address does not stretch a small screen', async ({ page }) => {
  const address = `https://www.example.org/${'documente-istorice-'.repeat(8)}.html`;
  await page.setViewportSize({ width: 320, height: 640 });
  // Every text a reader or an editor can write, wherever the page shows it.
  await page.route(/\/rest\/v1\/(articles|comments|categories|journeys)\?/, async (route) => {
    const answer = await route.fetch();
    const text = (await answer.text())
      .replace(/"((?:title|excerpt|content|description|place_name|name)_(?:en|ro)|content|display_name)":"(?=[^"])/g, `"$1":"${address} `);
    await route.fulfill({ response: answer, body: text });
  });
  for (const path of ['/', STORY, '/categories', '/map?view=list']) {
    await page.goto(path);
    await expect(page.getByText(address.slice(0, 40)).first()).toBeAttached();
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBe(0);
  }
});

test('the wheel moves the page on once a side column has reached its end', async ({ page, isMobile }) => {
  test.skip(isMobile, 'columns side by side only');
  await page.setViewportSize({ width: 1366, height: 700 });
  await page.goto('/privacy');
  const side = page.locator('.rs-legal-side');
  await expect(side).toBeVisible();
  expect(await side.evaluate((column) => column.scrollHeight - column.clientHeight)).toBeGreaterThan(0);
  await side.hover();
  await expect(async () => {
    await page.mouse.wheel(0, 400);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  }).toPass();
});
