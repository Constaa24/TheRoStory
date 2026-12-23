import { test, expect, type Page } from './fixtures';

/**
 * The Atlas at /map. It runs against the real archive, so nothing here
 * assumes particular stories, counts or dates — and it holds whether or not
 * the Atlas migration (place and date columns, journeys) has been applied:
 * before it, every story sits at its county and the timeline is empty.
 */

const open = async (page: Page, path = '/map') => {
  await page.goto(path);
  await expect(page.locator('.at-frame')).toBeAttached({ timeout: 20_000 });
};

/** "25 stories match" → 25 */
const matchCount = async (page: Page) => Number((await page.locator('.at-pane .at-count').first().innerText()).match(/\d+/)?.[0]);

test('the list view names every story the map shows', async ({ page }) => {
  await open(page);
  const n = await matchCount(page);
  expect(n).toBeGreaterThan(0);

  await page.locator('[data-view="list"]').click();
  await expect(page.locator('.at-frame')).toBeHidden();
  await expect(page.locator('.at-lv tbody tr:not(.at-era-row)')).toHaveCount(n);
  await expect(page).toHaveURL(/view=list/);
});

test('on a phone the list and the map keep to the screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, '/ro/map');

  // The map's tools and its zoom share the strip above it without touching.
  const tools = await page.locator('.at-tool-btn').last().boundingBox();
  const zoom = await page.locator('.at-zoom').boundingBox();
  const svg = await page.locator('.at-svg').boundingBox();
  expect(tools!.x + tools!.width).toBeLessThanOrEqual(zoom!.x);
  expect(tools!.y + tools!.height).toBeLessThanOrEqual(svg!.y + 1);

  // The table used to be wider than the phone, its last columns cut off.
  await page.locator('[data-view="list"]').click();
  const table = page.getByRole('table');
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader')).toHaveCount(5);
  // Not `innerWidth`: a phone zooms out to fit a page that is too wide, and that number grows with it.
  const over = await table.evaluate((t) => [...t.querySelectorAll('td')].filter((c) => c.getBoundingClientRect().right > document.documentElement.clientWidth).length);
  expect(over).toBe(0);
});

test('a shelf chosen by keyboard filters the stories and lands in the URL', async ({ page }) => {
  await open(page);
  const all = await matchCount(page);

  const allShelves = page.locator('.at-shelf-chip[data-theme="all"]');
  await expect(allShelves).toHaveAttribute('aria-pressed', 'true');
  await allShelves.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');

  await expect(page.locator('.at-shelf-chip[aria-pressed="true"]')).not.toHaveAttribute('data-theme', 'all');
  await expect(page).toHaveURL(/theme=/);
  const chip = page.locator('.at-af-chip[data-clear="theme"]');
  await expect(chip).toBeVisible();
  expect(await matchCount(page)).toBeLessThanOrEqual(all);

  // Removing the chip undoes it, and focus doesn't fall to the top of the page.
  await chip.click();
  await expect(page).not.toHaveURL(/theme=/);
  await expect(allShelves).toBeFocused();
  expect(await matchCount(page)).toBe(all);
});

test('a story opens a card that links to it, and Escape closes it', async ({ page }) => {
  await open(page);
  const row = page.locator('.at-row').first();
  const title = (await row.locator('.at-row-title').innerText()).trim();
  await row.click();

  const card = page.locator('#at-card-title');
  await expect(card).toHaveText(title);
  await expect(card).toBeFocused();
  await expect(page).toHaveURL(/story=art_/);
  await expect(page.locator('a.at-btn-gold[href*="/article/"]')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(page).not.toHaveURL(/story=/);
});

test('back from a story returns to it on the Atlas', async ({ page }) => {
  await open(page);
  await page.locator('.at-row').first().click();
  const title = (await page.locator('#at-card-title').innerText()).trim();

  await page.locator('a.at-btn-gold[href*="/article/"]').click();
  await expect(page).toHaveURL(/\/article\//);
  await page.goBack();

  await expect(page.locator('#at-card-title')).toHaveText(title, { timeout: 20_000 });
});

test('a county with no story offers a pitch, not a vote', async ({ page }) => {
  await open(page);
  const tab = page.locator('#at-tab-unwritten');
  test.skip(!(await tab.count()), 'every county already has a story');

  await tab.click();
  const chip = page.locator('.at-county-chip').first();
  const county = (await chip.innerText()).trim();
  await chip.click();

  await expect(page.locator('#at-card-title')).toHaveText(county);
  await expect(page.locator('.at-card a[href$="/contact-us"]')).toBeVisible();
  await expect(page.getByText(/vote/i)).toHaveCount(0);
});

test('the timeline range is a pair of keyboard sliders', async ({ page }) => {
  await open(page);
  const from = page.locator('.at-tl-handle').first();
  test.skip(!(await from.count()), 'no story has a date in this environment');

  const start = Number(await from.getAttribute('aria-valuenow'));
  await from.focus();
  await page.keyboard.press('PageUp');
  await expect(from).toHaveAttribute('aria-valuenow', String(start + 100));
  await expect(page.locator('.at-af-chip[data-clear="range"]')).toBeVisible();
  await expect(page).toHaveURL(/from=/);

  await page.keyboard.press('Home');
  await expect(from).toHaveAttribute('aria-valuenow', String(start));
  await expect(page).not.toHaveURL(/from=/);
});

/** Where the camera is: the map's own transform. */
const camera = (page: Page) => page.locator('.at-svg > g').first().getAttribute('transform');

test('taking hold of the map stops it flying', async ({ page }) => {
  await open(page);
  // The map at the top of the screen, so a phone's card doesn't cover it.
  await page.locator('.at-frame').evaluate((frame) => frame.scrollIntoView({ behavior: 'instant' }));
  const box = (await page.locator('.at-svg').boundingBox())!;
  const sea = { x: box.x + box.width * 0.96, y: box.y + box.height * 0.3 };
  const start = await camera(page);

  // The first row flies the map to its story; the reader catches it halfway.
  await page.locator('.at-row').first().evaluate((row: HTMLElement) => row.click());
  await expect.poll(() => camera(page)).not.toBe(start);
  await page.mouse.move(sea.x, sea.y);
  await page.mouse.down();
  await page.waitForTimeout(100);
  const caught = await camera(page);
  await page.waitForTimeout(400);
  expect(await camera(page)).toBe(caught);

  await page.mouse.move(sea.x - 60, sea.y, { steps: 3 });
  expect(await camera(page)).not.toBe(caught);
  await page.mouse.up();
});

test('after a pinch, the finger still down goes on moving the map', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'needs fingers');
  await open(page);
  await page.locator('.at-svg').scrollIntoViewIfNeeded();
  const box = (await page.locator('.at-svg').boundingBox())!;
  const y = box.y + box.height * 0.5;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [id: number, x: number][]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x]) => ({ id, x: box.x + x, y })) });

  const start = await camera(page);
  await touch('touchStart', [0, 150], [1, 210]);
  for (const d of [10, 25, 40, 55]) await touch('touchMove', [0, 150 - d], [1, 210 + d]);
  const pinched = await camera(page);
  expect(pinched).not.toBe(start);

  await touch('touchEnd', [0, 95]);
  for (const x of [105, 125, 145]) await touch('touchMove', [0, x]);
  await expect.poll(() => camera(page)).not.toBe(pinched);
  await touch('touchEnd');
  // Letting go isn't a tap: nothing opens.
  await expect(page.locator('#at-card-title')).toHaveCount(0);
});

test('a drag that starts on a pin moves the map, and a tap still opens the pin', async ({ page }) => {
  await open(page);
  await page.locator('.at-frame').evaluate((frame) => frame.scrollIntoView({ behavior: 'instant' }));
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const frame = (await page.locator('.at-frame').boundingBox())!;
  // Any pin well inside the map.
  const spot = await page.locator('.at-pin:not([aria-hidden])').evaluateAll((pins, f) => {
    for (const pin of pins) {
      const r = pin.getBoundingClientRect();
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      if (x > f.x + 90 && x < f.x + f.width - 90 && y > f.y + 90 && y < f.y + f.height - 60 && document.elementFromPoint(x, y)?.closest('.at-pin') === pin) return { x, y };
    }
    return null;
  }, frame);
  expect(spot).not.toBeNull();

  const before = await camera(page);
  await page.mouse.move(spot!.x, spot!.y);
  await page.mouse.down();
  await page.mouse.move(spot!.x + 40, spot!.y + 10, { steps: 4 });
  await page.mouse.up();
  expect(await camera(page)).not.toBe(before);
  await expect(page.locator('#at-card-title')).toHaveCount(0);

  await page.mouse.click(spot!.x + 40, spot!.y + 10);
  await expect(page.locator('#at-card-title')).toBeVisible();
});

test('on a phone the pin and the journey show above the card', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a wide screen has the card beside the map');
  /** How far inside the gap between the header and the card a place is. */
  const clearance = (selector: string) => page.locator(selector).evaluateAll((pins) => {
    const top = document.querySelector('.ed-nav')!.getBoundingClientRect().bottom;
    const bottom = window.innerHeight - document.querySelector<HTMLElement>('.at-sheet')!.offsetHeight;
    return pins.length ? Math.min(...pins.map((pin) => {
      const r = pin.getBoundingClientRect();
      const y = r.y + r.height / 2;
      return Math.min(y - top, bottom - y);
    })) : null;
  });

  // From a link: the card used to open over the whole map.
  await open(page);
  await page.locator('.at-row').nth(4).evaluate((row: HTMLElement) => row.click());
  await expect(page).toHaveURL(/story=/);
  const link = page.url();
  await page.goto('about:blank');
  await page.goto(link);
  await expect(page.locator('.at-pin.at-sel')).toBeVisible();
  await expect.poll(() => clearance('.at-pin.at-sel')).toBeGreaterThan(30);

  // A journey starts from below the map, and is drawn on it.
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const journeys = page.locator('#at-tab-journeys');
  test.skip(!(await journeys.count()), 'no journeys in this environment');
  await journeys.click();
  await page.getByRole('button', { name: 'Start the journey' }).first().click();
  await expect(page.locator('.at-pin:has(.at-pin-num)').first()).toBeVisible();
  await expect.poll(() => clearance('.at-pin:has(.at-pin-num)')).toBeGreaterThan(10);
});

test('back from a story returns to the same place in the list', async ({ page }) => {
  await open(page);
  const row = page.locator('.at-row').nth(9);
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await row.evaluate((r: HTMLElement) => r.click());
  await expect(page.locator('#at-card-title')).toBeVisible();
  const place = await page.evaluate(() => Math.round(window.scrollY));
  await page.locator('a.at-btn-gold[href*="/article/"]').evaluate((a: HTMLElement) => a.click());
  await expect(page).toHaveURL(/\/article\//);
  await page.goBack();
  await expect(page.locator('#at-card-title')).toBeVisible();
  // It went back to the top: choosing a story had changed the address.
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(place);
});

test('closing a story in the list gives the keyboard back its row', async ({ page, isMobile }) => {
  await open(page, '/map?view=list');
  const row = page.locator('.at-lv-title').nth(3);
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#at-card-title')).toBeFocused();
  if (isMobile) await page.locator('.at-card').getByRole('button', { name: 'Close' }).click();
  else await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('years from a link that are off the timeline filter nothing', async ({ page }) => {
  await open(page);
  const all = await matchCount(page);
  await open(page, '/map?from=5000&to=6000');
  await expect(page.locator('.at-af-chip[data-clear="range"]')).toHaveCount(0);
  expect(await matchCount(page)).toBe(all);
});

test('the timeline plays on from where it was after a while in another tab', async ({ page }) => {
  await page.clock.install();
  await open(page);
  const play = page.locator('.at-play');
  test.skip(!(await play.count()), 'no story has a date in this environment');
  await play.click();
  await page.clock.runFor(1000);
  await expect(page.locator('.at-readout-yr')).not.toHaveText('');
  // Half a minute with no frames drawn, then the tab is looked at again.
  await page.clock.fastForward(30_000);
  await page.clock.runFor(100);
  await expect(page.locator('.at-readout-yr')).toHaveText(/\d/);
  await expect(play).toHaveAttribute('aria-pressed', 'true');
});
