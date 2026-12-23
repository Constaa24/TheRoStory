import { readFileSync } from 'node:fs';
import { test, expect, type BrowserContext, type Page } from './fixtures';

/** The film player with a film that really plays: twelve seconds of a counting number. */

const FILM = 'art_c2d6a6bf-9009-4829-a34d-18c906cf55d9';
const SUBTITLES = 'https://onenyxkwpeayxewbiuvs.supabase.co/storage/v1/object/public/articles/stories/subtitles/film.vtt';
const clip = readFileSync(new URL('./assets/film.webm', import.meta.url));
const words = `WEBVTT\n\n${[0, 2, 4, 6, 8].map((t) => `00:00:0${t}.200 --> 00:00:0${t + 1}.900\nWords at ${t}\n`).join('\n')}`;

const serveFilm = async (context: BrowserContext) => {
  await context.route('**/rest/v1/articles?*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const film = { subtitles_en_url: SUBTITLES, film_chapters: [{ t: 0, en: 'The start', ro: 'Începutul' }, { t: 5, en: 'The storm', ro: 'Furtuna' }] };
    const dress = (row: { id?: string }) => (row.id === FILM ? { ...row, ...film } : row);
    await route.fulfill({ response, json: Array.isArray(body) ? body.map(dress) : dress(body) });
  });
  await context.route(SUBTITLES, (route) => route.fulfill({ contentType: 'text/vtt', headers: { 'access-control-allow-origin': '*' }, body: words }));
  // In pieces, as storage answers: without them a browser can't seek.
  await context.route(/\.(mp4|webm|mov)(\?|$)/, (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? '');
    const from = Number(range?.[1] ?? 0);
    const to = Number(range?.[2] || clip.length - 1);
    return route.fulfill({
      status: range ? 206 : 200,
      contentType: 'video/webm',
      headers: { 'accept-ranges': 'bytes', ...(range && { 'content-range': `bytes ${from}-${to}/${clip.length}` }) },
      body: clip.subarray(from, to + 1),
    });
  });
};

const film = (page: Page) => page.evaluate(() => {
  const { paused, currentTime, volume } = document.querySelector('video')!;
  return { paused, currentTime, volume };
});
const controls = (page: Page) => page.locator('.video-frame').getByRole('slider', { name: 'Seek' }).locator('..');

const open = async (page: Page) => {
  await page.goto(`/article/${FILM}`);
  await expect(page.getByText('0:00 / 0:12')).toBeVisible();
  const frame = page.locator('.video-frame');
  await frame.scrollIntoViewIfNeeded();
  return frame;
};

test.beforeEach(async ({ context }) => { await serveFilm(context); });

test('plays, hides its controls while nothing moves, and brings them back', async ({ page, isMobile }) => {
  const frame = await open(page);
  await page.getByRole('button', { name: 'Play the film' }).click();
  await expect(page.locator('.sb-caption')).toHaveText('Words at 0');
  await expect(controls(page)).toHaveCSS('opacity', '0', { timeout: 6000 });

  const spot = { x: 60, y: 40 };
  if (isMobile) {
    // The first tap only shows the controls: it used to stop the film.
    await frame.tap({ position: spot });
    await expect(controls(page)).toHaveCSS('opacity', '1');
    expect((await film(page)).paused).toBe(false);
    await frame.tap({ position: spot });
  } else {
    await frame.hover({ position: spot });
    await expect(controls(page)).toHaveCSS('opacity', '1');
    expect((await film(page)).paused).toBe(false);
    await frame.click({ position: spot });
  }
  expect((await film(page)).paused).toBe(true);
});

test('the keyboard goes by chapter, and a line of the words plays from there', async ({ page }) => {
  await open(page);
  const seek = page.getByRole('slider', { name: 'Seek' });
  await seek.focus();
  await page.keyboard.press('PageDown');
  await expect(seek).toHaveAttribute('aria-valuetext', '0:05 / 0:12 · The storm');
  await page.keyboard.press('ArrowRight');
  await expect(seek).toHaveAttribute('aria-valuetext', '0:10 / 0:12 · The storm');
  await page.keyboard.press('Home');
  await expect(seek).toHaveAttribute('aria-valuetext', '0:00 / 0:12 · The start');

  await page.locator('.sb-cue', { hasText: 'Words at 6' }).click();
  await expect.poll(async () => (await film(page)).paused).toBe(false);
  expect((await film(page)).currentTime).toBeGreaterThanOrEqual(6);
});

test('the sound can be set, and its slider stays inside the player', async ({ page, isMobile }) => {
  const frame = await open(page);
  if (isMobile) await page.getByRole('button', { name: 'Volume' }).tap();
  else await page.getByRole('button', { name: 'Mute' }).hover();
  const slider = page.getByRole('slider', { name: 'Volume' });
  await slider.fill('0.3');
  expect((await film(page)).volume).toBeCloseTo(0.3);
  const [box, around] = [await slider.locator('..').boundingBox(), await frame.boundingBox()];
  expect(box!.y).toBeGreaterThanOrEqual(around!.y);
  expect(box!.x).toBeGreaterThanOrEqual(around!.x);
  expect(box!.x + box!.width).toBeLessThanOrEqual(around!.x + around!.width);
});

test('full screen brings the controls along', async ({ page, isMobile }) => {
  test.skip(isMobile, 'an emulated phone has no full screen');
  await open(page);
  await page.getByRole('button', { name: 'Full screen' }).click();
  await expect(page.getByRole('button', { name: 'Leave full screen' })).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement?.className)).toBe('video-frame');
  await page.getByRole('button', { name: 'Leave full screen' }).click();
  await expect(page.getByRole('button', { name: 'Full screen' })).toBeVisible();
});
