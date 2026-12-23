import { test, expect } from './fixtures';

/** What a reader on a train sees once the line drops. */
test('without a connection a page says so, and opens once there is one', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'the same on every screen');
  await page.goto('/');
  // The service worker keeps the site's own files, and takes over on the next page.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.goto('/support');
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  let online = false;
  await context.route(/\.supabase\.co\//, (route) => (online ? route.fallback() : route.abort('internetdisconnected')));
  await context.setOffline(true);
  await page.goto('/categories');
  await expect(page.getByRole('banner')).toBeVisible();
  // Supabase's client asks three more times, over 7 s, before it gives up.
  const again = page.getByRole('main').getByRole('button', { name: /try again/i });
  await expect(again).toBeVisible({ timeout: 15_000 });

  online = true;
  await context.setOffline(false);
  await again.click();
  await expect(page.locator('main a[href^="/category/"]')).not.toHaveCount(0);
});

test('a picture that cannot be loaded leaves its frame plain', async ({ page }) => {
  await page.route(/\/storage\/v1\/render\/image\//, (route) => route.abort());
  await page.goto('/');
  const cover = page.locator('.rs-card-img').first();
  await cover.scrollIntoViewIfNeeded();
  await expect(cover).toHaveAttribute('data-failed', '');
  await expect(cover).toBeHidden();
});
