import { test, expect } from './fixtures';

const FILM_WITH_LONG_TEXT = '/article/art_vid_1774215760524';
const VISUAL_ESSAY = '/article/art_car_1772204282927';

test.describe('on paper', () => {
  test('a film prints its whole text, and nothing that only works on a screen', async ({ page }) => {
    await page.goto(FILM_WITH_LONG_TEXT);
    const words = page.locator('.rs-story-main .sb-prose');
    await words.getByRole('button', { name: 'Read the whole story' }).click();
    const ending = (await words.locator('p').last().innerText()).trim();
    await words.getByRole('button', { name: 'Show less' }).click();
    expect(await words.innerText()).not.toContain(ending);

    await page.emulateMedia({ media: 'print' });
    expect(await words.innerText()).toContain(ending);
    await expect(page.locator('.skip-link')).toBeHidden();
    await expect(page.getByRole('banner')).toBeHidden();
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  });

  test('a visual essay prints every frame', async ({ page }) => {
    await page.goto(VISUAL_ESSAY);
    const frames = page.locator('.rs-print-frames > li');
    await expect(frames).not.toHaveCount(0);
    await expect(frames.first()).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    for (const frame of await frames.all()) {
      await expect(frame.locator('img')).toBeVisible();
      await expect(frame.locator('figcaption')).not.toBeEmpty();
    }
  });

  test('a page printed as it opens is not still fading in', async ({ page }) => {
    await page.emulateMedia({ media: 'print' });
    await page.goto('/privacy');
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toBeVisible();
    // Every wrapper around it, up to the page itself.
    expect(await heading.evaluate((node) => {
      const fading: string[] = [];
      for (let e: Element | null = node; e; e = e.parentElement) if (e.getAnimations().length) fading.push(e.className);
      return fading;
    })).toEqual([]);
  });
});
