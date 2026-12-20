import { test, expect, signInAs, type Page } from './fixtures';

/** Things that once broke without any other test noticing (December 2026). */

const JOURNEY_POEM = '/article/art_26090cfc-d7f8-47e1-b23f-2964d9d55a81';
const pathOf = (page: Page) => new URL(page.url()).pathname;

test.describe('search', () => {
  /** Opens the search, types, and holds the answer back until `answer()`. */
  const searchAndHold = async (page: Page) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => { answer = resolve; });
    let asked = () => {};
    const wasAsked = new Promise<void>((resolve) => { asked = resolve; });
    await page.route('**/rpc/search_articles', async (route) => { asked(); await held; await route.continue(); });
    await page.goto('/support');
    // The button, not Ctrl+K: it can only be pressed once the page is ready.
    await page.getByRole('button', { name: /search/i }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.type('Castle');
    await page.keyboard.press('Enter');
    await wasAsked;
    return answer;
  };

  test('Enter before the results waits for them and opens the first', async ({ page }) => {
    const answer = await searchAndHold(page);
    answer();
    await expect(page).toHaveURL(/\/article\//);
  });

  test('closing the search forgets that Enter', async ({ page }) => {
    const answer = await searchAndHold(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    const answered = page.waitForResponse('**/rpc/search_articles');
    answer();
    await (await answered).finished();
    // Two frames: longer than the page needs to act on an answer.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(pathOf(page)).toBe('/support');
  });
});

test('the strip naming a journey does not push the story down', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.shift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  // The journeys a little after the story, as on a slow line.
  await page.route('**/rest/v1/journeys?*', async (route) => {
    await new Promise((r) => setTimeout(r, 250));
    await route.fallback();
  });
  await page.goto(JOURNEY_POEM);
  await expect(page.locator('.rs-journey-next')).toContainText(':');
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.05);
});

test.describe('the desk', () => {
  test('asks a signed-out visitor to sign in, and remembers the page', async ({ page }) => {
    await page.goto('/admin?section=newsletter');
    await expect(page).toHaveURL(/\/auth$/);
    expect(await page.evaluate(() => sessionStorage.getItem('rostory_return_to'))).toBe('/admin?section=newsletter');
  });

  test('stays open when the first role lookup fails', async ({ page, context }) => {
    await signInAs(context, 'admin', { failFirstRoleLookup: true });
    await page.goto('/admin?section=journeys');
    await expect(page.getByRole('tab', { name: 'Journeys' })).toHaveAttribute('aria-selected', 'true');
  });

  test('sends a reader home', async ({ page, context }) => {
    await signInAs(context, 'reader');
    await page.goto('/admin');
    await expect.poll(() => pathOf(page)).toBe('/');
  });

  test('opens the overview for a section that does not exist', async ({ page, context }) => {
    await signInAs(context, 'admin');
    await page.goto('/admin?section=nonsense');
    await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  });

  for (const section of ['storage', 'permissions', 'users']) {
    test(`opens the overview for a writer asking for ${section}`, async ({ page, context }) => {
      await signInAs(context, 'writer');
      await page.goto(`/admin?section=${section}`);
      await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tabpanel')).toHaveCount(1);
    });
  }
});

test('signing out on a private page leaves nothing behind in the tab', async ({ page, context }) => {
  await signInAs(context, 'reader');
  await page.goto(JOURNEY_POEM);
  const note = page.locator('textarea').first();
  await expect(async () => {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight * 0.6));
    await expect(note).toBeVisible({ timeout: 1000 });
  }).toPass();
  await note.fill('Half a thought');
  await expect.poll(() => page.evaluate(() => Object.keys(sessionStorage).some((k) => k.startsWith('rostory_note_draft:')))).toBe(true);

  await page.goto('/profile?tab=settings');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.locator('.rs-logout').click();
  await expect.poll(() => pathOf(page)).toBe('/');
  const left = await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('rostory_note_draft:') || k === 'rostory_return_to'));
  expect(left).toEqual([]);
});
