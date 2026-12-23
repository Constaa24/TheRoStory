import { test, expect } from './fixtures';

const FULL_SHELF = 'cat_1771872253710';
const PAGE = 36;

/** Enough stories on one shelf for a second page; the archive has none that full. */
const story = (i: number) => ({
  id: `art_stand_in_${i}`, type: 'text', subtype: 'essay', title_en: `Stand-in story ${i}`, title_ro: `Poveste de probă ${i}`,
  category_id: FULL_SHELF, is_published: true, created_at: new Date(Date.UTC(2026, 0, 1) - i * 86_400_000).toISOString(),
});

test('a page still loading for one shelf does not land on the next', async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  let second = 0;
  await page.route('**/rest/v1/articles?*', async (route) => {
    const { searchParams } = new URL(route.request().url());
    if (searchParams.get('category_id') !== `eq.${FULL_SHELF}`) return route.fallback();
    const from = Number(searchParams.get('offset') ?? 0);
    if (from > 0) { second += 1; await held; }
    const rows = Array.from({ length: from > 0 ? 4 : PAGE }, (_, i) => story(from + i));
    await route.fulfill({
      json: rows,
      headers: { 'content-range': `${from}-${from + rows.length - 1}/${PAGE + 4}`, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' },
    });
  });

  await page.goto(`/category/${FULL_SHELF}`);
  await expect(page.getByText('Stand-in story 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Turn the page \(4 more\)/ }).click();
  await expect.poll(() => second).toBe(1);

  const next = page.getByRole('list').filter({ has: page.locator('.rs-pill-link') }).getByRole('link').first();
  const nextName = (await next.innerText()).trim();
  await next.click();
  await expect(page.getByRole('heading', { level: 1, name: nextName })).toBeVisible();

  const answered = page.waitForResponse((r) => r.url().includes(FULL_SHELF) && r.url().includes('offset=36'));
  answer();
  await (await answered).finished();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await expect(page.getByText(/Stand-in story/)).toHaveCount(0);
});

test('an unknown shelf is a page that does not exist', async ({ page }) => {
  await page.goto('/category/cat_no_such_shelf');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('main h1')).toBeVisible();
});
