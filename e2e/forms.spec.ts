import { test, expect, type Page } from './fixtures';

/** The forms anyone can send. Every function they call is answered here: nothing is sent. */

const answer = (page: Page, name: string, status: number, json: unknown) =>
  page.route(`**/functions/v1/${name}`, (route) => route.fulfill({ status, json }));

test.describe('the letter to the archive', () => {
  const letter = (page: Page) => page.getByLabel('Your letter');
  const fill = async (page: Page) => {
    await letter(page).fill('My grandmother danced at the Union ball.');
    await page.getByLabel('Signed, your name').fill('Ana');
    await page.getByLabel('Where we can write back').fill('ana@example.com');
  };
  const send = (page: Page) => page.getByRole('button', { name: 'Send the letter' }).click();

  test('is kept while the reader looks at the privacy policy', async ({ page }) => {
    await page.goto('/contact-us');
    await page.getByText('Correction', { exact: true }).click();
    await fill(page);
    await page.locator('form').getByRole('link', { name: 'Privacy Policy' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
    await page.goBack();
    await expect(letter(page)).toHaveValue('My grandmother danced at the Union ball.');
    await expect(page.getByLabel('Signed, your name')).toHaveValue('Ana');
    await expect(page.getByRole('radio', { name: 'Correction' })).toBeChecked();
  });

  test('says what is missing, and goes there', async ({ page }) => {
    await page.goto('/contact-us');
    await send(page);
    await expect(letter(page)).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(3);
    await letter(page).fill('A letter that is long enough.');
    await send(page);
    await expect(page.getByLabel('Signed, your name')).toBeFocused();
    await expect(page.getByRole('alert')).toHaveCount(2);
  });

  test('stays in the form when it is refused, and says when it has gone', async ({ page }) => {
    await answer(page, 'contact-email', 429, { error: 'rate_limited' });
    await page.goto('/contact-us');
    await fill(page);
    await send(page);
    await expect(page.getByRole('alert')).toContainText('Your letter is still here');
    await expect(letter(page)).toHaveValue('My grandmother danced at the Union ball.');

    await page.unroute('**/functions/v1/contact-email');
    await answer(page, 'contact-email', 200, { ok: true });
    await send(page);
    const sent = page.getByRole('heading', { name: 'Your letter is on its way.' });
    await expect(sent).toBeFocused();
    await expect(page.getByText('ana@example.com')).toBeVisible();
    await page.getByRole('button', { name: 'Write another letter' }).click();
    await expect(letter(page)).toHaveValue('');
  });
});

test.describe('the newsletter', () => {
  test('says what to do next, or what is wrong with the address', async ({ page }) => {
    await answer(page, 'newsletter-subscribe', 400, { error: 'invalid_email' });
    await page.goto('/');
    await page.getByLabel('Your email address').fill('ana@example');
    await page.getByRole('button', { name: 'Send me the letters' }).click();
    await expect(page.locator('#nl-problem')).toContainText('doesn’t look right');

    await page.unroute('**/functions/v1/newsletter-subscribe');
    await answer(page, 'newsletter-subscribe', 200, { ok: true });
    await page.getByLabel('Your email address').fill('ana@example.com');
    await page.getByRole('button', { name: 'Send me the letters' }).click();
    await expect(page.getByText('check your inbox to confirm')).toBeFocused();
  });

  test('a confirmation that fails on the way can be tried again', async ({ page }) => {
    await answer(page, 'newsletter-confirm', 500, { ok: false, error: 'server' });
    await page.goto('/newsletter/confirm?token=abc');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('It could not be confirmed');
    await page.unroute('**/functions/v1/newsletter-confirm');
    await answer(page, 'newsletter-confirm', 200, { ok: true });
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText("You're in!");
  });

  test('an expired confirmation offers a fresh one, in the reader’s language', async ({ page }) => {
    await answer(page, 'newsletter-confirm', 200, { ok: false, error: 'expired' });
    await page.goto('/ro/newsletter/confirm?token=abc');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Linkul a expirat');
    await expect(page.getByLabel('Adresa ta de email')).toBeVisible();
  });
});

test('the contents of a legal page fold away once a section is picked', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/terms');
  const fold = page.locator('.rs-legal-contents');
  await fold.locator('summary').click();
  const entry = fold.getByRole('link').nth(5);
  const heading = await entry.innerText();
  await entry.click();
  await expect(fold).not.toHaveAttribute('open');
  const section = page.getByRole('heading', { level: 2, name: heading, exact: true });
  await expect(section).toBeInViewport();
  // Under the site's header, not behind it.
  const top = (await section.boundingBox())!.y;
  expect(top).toBeGreaterThan(await page.locator('.ed-nav').evaluate((nav) => nav.getBoundingClientRect().bottom));
  expect(top).toBeLessThan(200);
});
