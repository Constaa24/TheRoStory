import { test, expect, signInAs, type Page } from './fixtures';

/** What the audit of 22 December 2026 found, so it stays found. */

const FILM = '/article/art_c2d6a6bf-9009-4829-a34d-18c906cf55d9';

/** The whole of a panel is on the screen, and the page doesn't scroll sideways. */
const expectOnScreen = async (page: Page, selector: string, width: number) => {
  const box = (await page.locator(selector).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
};

test.describe('panels on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phones only');

  for (const width of [320, 390]) {
    test(`the account panel fits at ${width}, signed out and in`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/support');
      await page.getByRole('button', { name: 'Account', exact: true }).click();
      await expect(page.locator('.rs-pop-account')).toBeVisible();
      await expectOnScreen(page, '.rs-pop-account', width);
      await signInAs(context, 'admin');
      await page.reload();
      await page.getByRole('button', { name: 'Account', exact: true }).click();
      await expect(page.locator('.rs-pop-account .rs-logout')).toBeVisible();
      await expectOnScreen(page, '.rs-pop-account', width);
    });

    test(`the desk's New story menu fits at ${width}`, async ({ page, context }) => {
      await signInAs(context, 'admin');
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/admin');
      await page.getByRole('button', { name: /new story/i }).click();
      const menu = page.locator('#new-story-kinds');
      await expect(menu).toBeVisible();
      const box = (await menu.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    });
  }
});

test('a film that fails offers another try', async ({ page }) => {
  let refuse = true;
  await page.route(/\.mp4(\?|$)/, (route) => (refuse ? route.abort() : route.fulfill({ status: 200, contentType: 'video/mp4', body: '' })));
  await page.goto(FILM);
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  refuse = false;
  const asked = page.waitForRequest(/\.mp4(\?|$)/);
  await again.click();
  await asked;
});

test('the newsletter desk says so when the stories cannot be loaded', async ({ page, context }) => {
  await signInAs(context, 'admin');
  let fail = true;
  await context.route('**/rest/v1/articles?*', (route) => (fail ? route.fulfill({ status: 500, json: { message: 'stand-in failure' } }) : route.fallback()));
  await page.goto('/admin?section=newsletter');
  const alert = page.getByText("The stories could not be loaded, so the letter can't be sent yet.");
  await expect(alert).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(alert).toBeHidden();
});

test('leaving a half-written journey asks first', async ({ page, context }) => {
  await signInAs(context, 'admin');
  await page.goto('/admin?section=journeys');
  await page.getByRole('button', { name: /new journey/i }).click();
  await page.locator('#jr-title-en, input[id^="jr-"]').first().fill('A new road');
  const questions: string[] = [];
  page.on('dialog', (d) => { questions.push(d.message()); void d.dismiss(); });
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect.poll(() => questions.length).toBe(1);
  await expect(page.getByRole('tab', { name: 'Journeys' })).toHaveAttribute('aria-selected', 'true');
});

test('a story saved elsewhere is not overwritten without asking', async ({ page, context }) => {
  await signInAs(context, 'admin');
  const saves: string[] = [];
  await context.route('**/rest/v1/articles?*', async (route) => {
    const request = route.request();
    if (request.method() !== 'PATCH') {
      // Asked again after the refused save: someone saved it since.
      if (saves.length && new URL(request.url()).searchParams.get('select') === 'updated_at') return route.fulfill({ json: [{ updated_at: '2099-01-01T00:00:00+00:00' }] });
      return route.fallback();
    }
    saves.push(request.url());
    return route.fulfill({ json: saves.length === 1 ? [] : [{ id: 'x' }] });
  });
  await page.goto('/admin/text-story/edit/art_ee60d4bc-146f-4773-b891-91bdf287f9cb');
  const save = page.getByRole('button', { name: 'Save changes' });
  await expect(save).toBeEnabled();
  let answer = false;
  const questions: string[] = [];
  page.on('dialog', (d) => { questions.push(d.message()); void (answer ? d.accept() : d.dismiss()); });
  await save.click();
  await expect.poll(() => questions.length).toBe(1);
  expect(questions[0]).toContain('changed in another tab');
  expect(saves[0]).toContain('updated_at=eq.');
  await expect(page).toHaveURL(/\/edit\//);

  saves.length = 0;
  answer = true;
  await save.click();
  await expect(page).toHaveURL(/\/admin$/);
  expect(saves).toHaveLength(2);
  expect(saves[1]).not.toContain('updated_at');
});

test('a writer cannot open a published story in the editor', async ({ page, context }) => {
  await signInAs(context, 'writer');
  await context.route('**/rest/v1/articles?*', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const h = route.request().headers();
    const response = await route.fetch({ headers: { ...h, authorization: `Bearer ${h.apikey}` } });
    const body = await response.json();
    const mine = (r: object) => ({ ...r, user_id: '00000000-0000-4000-8000-0000000000e2' });
    await route.fulfill({ response, json: Array.isArray(body) ? body.map(mine) : mine(body) });
  });
  await page.goto('/admin/text-story/edit/art_ee60d4bc-146f-4773-b891-91bdf287f9cb');
  await expect(page.getByText('This story is published, so only an editor can change it.')).toBeVisible();
  await expect(page).toHaveURL(/\/admin$/);
});

test('the sign-up form says what a password needs', async ({ page }) => {
  await page.goto('/auth');
  await page.getByRole('tab', { name: /create|sign up/i }).click();
  await expect(page.locator('#signup-password')).toHaveAccessibleDescription(/8/);
});
