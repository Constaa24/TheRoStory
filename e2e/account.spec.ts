import { test, expect, signInAs, STAND_IN, type BrowserContext, type Page } from './fixtures';

/** A reader's account. Supabase Auth and every write are answered here. */

const POEM = 'art_1773529789630';
const auth = (page: Page, path: string, status: number, json: unknown) =>
  page.route(`**/auth/v1/${path}*`, (route) => route.fulfill({ status, json }));

test.describe('the sign-in page', () => {
  const signIn = async (page: Page) => {
    await page.goto('/auth');
    await page.getByLabel('Email').fill('ana@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a wrong one');
    await page.locator('form').getByRole('button', { name: 'Sign in' }).click();
  };

  test('says in the form that the password is wrong', async ({ page }) => {
    await auth(page, 'token', 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    await signIn(page);
    await expect(page.locator('form').getByRole('alert')).toHaveText('That email and password don’t match an account.');
    await expect(page.getByLabel('Email')).toHaveValue('ana@example.com');
  });

  test('offers the email again to someone who never confirmed it', async ({ page }) => {
    await auth(page, 'token', 400, { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
    await auth(page, 'resend', 200, {});
    await signIn(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Please verify your email');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await page.getByRole('button', { name: 'Send it again' }).click();
    // One email a minute: the button waits, and says so.
    await expect(page.getByRole('button', { name: /Send it again\s*\(\d+ s\)/ })).toBeDisabled();
  });

  test('a password reset ends on what to do next', async ({ page }) => {
    await auth(page, 'recover', 200, {});
    await page.goto('/auth');
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await page.getByLabel('Email').fill('ana@example.com');
    await page.getByRole('button', { name: 'Send the link' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
    // Never whether the address has an account.
    await expect(page.getByText('If ana@example.com has an account here')).toBeVisible();
    await page.getByRole('button', { name: 'Back to sign in' }).click();
    await expect(page.getByLabel('Email')).toHaveValue('ana@example.com');
  });

  test('answers a new address and a known one alike', async ({ page }) => {
    const signUp = async () => {
      await page.goto('/auth?mode=signup');
      await page.getByLabel('Display name').fill('Ana');
      await page.getByLabel('Email').fill('ana@example.com');
      await page.getByLabel('Password', { exact: true }).fill('a long enough one');
      await page.getByRole('button', { name: 'Create account' }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
      return page.locator('main').innerText();
    };
    await auth(page, 'signup', 200, { id: STAND_IN, email: 'ana@example.com', identities: [{}] });
    const fresh = await signUp();
    await page.unroute('**/auth/v1/signup*');
    await auth(page, 'signup', 422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' });
    const known = await signUp();
    expect(known.replace(/\d+ s/, '')).toBe(fresh.replace(/\d+ s/, ''));
  });

  test('explains a password that has leaked elsewhere', async ({ page }) => {
    await auth(page, 'signup', 422, { code: 422, error_code: 'weak_password', msg: 'Password is known to be weak and easy to guess', weak_password: { reasons: ['pwned'] } });
    await page.goto('/ro/auth?mode=signup');
    await page.locator('#name').fill('Ana');
    await page.locator('#signup-email').fill('ana@example.com');
    await page.locator('#signup-password').fill('password123');
    await page.getByRole('button', { name: 'Creează cont' }).click();
    await expect(page.locator('form').getByRole('alert')).toContainText('prea ușor de ghicit');
  });
});

test('a profile picture can be taken off again', async ({ page, context }) => {
  await signInAs(context, 'reader');
  const picture = `https://onenyxkwpeayxewbiuvs.supabase.co/storage/v1/object/public/avatars/${STAND_IN}/me.jpg`;
  let current: string | null = picture;
  const deleted: string[] = [];
  await context.route('**/rest/v1/profiles*', (route) => {
    const row = () => ({ id: STAND_IN, display_name: 'Ana', avatar_url: current });
    if (route.request().method() === 'PATCH') {
      current = route.request().postDataJSON().avatar_url;
      return route.fulfill({ json: [{ id: STAND_IN }] });
    }
    return route.fulfill({ json: row() });
  });
  await context.route('**/storage/v1/**', (route) => {
    if (route.request().method() === 'DELETE') { deleted.push(...route.request().postDataJSON().prefixes); return route.fulfill({ json: [] }); }
    return route.fallback();
  });

  await page.goto('/profile?tab=settings');
  await page.getByRole('button', { name: 'Remove it' }).click();
  await expect(page.getByText('Picture removed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upload a picture' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove it' })).toHaveCount(0);
  expect(current).toBeNull();
  expect(deleted).toEqual([`${STAND_IN}/me.jpg`]);
});

test.describe('notes under a story', () => {
  const note = (over: object) => ({
    id: '11111111-1111-4111-8111-111111111111', article_id: POEM, user_id: STAND_IN, user_display_name: 'Ana', user_avatar_url: null,
    content: 'My grandfather knew it by heart.', created_at: '2026-11-02T10:00:00Z', updated_at: null, hidden_at: null, by_staff: false, ...over,
  });
  const serve = async (context: BrowserContext, rows: object[]) =>
    context.route('**/rest/v1/comments*', (route) => route.request().method() === 'GET'
      ? route.fulfill({ json: rows, headers: { 'content-range': `0-${rows.length - 1}/${rows.length}` } })
      : route.fulfill({ json: [rows[0]] }));
  const toNotes = async (page: Page, path = '') => {
    await page.goto(`${path}/article/${POEM}`);
    await expect(async () => {
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await expect(page.getByText('My grandfather knew it by heart.')).toBeVisible({ timeout: 1000 });
    }).toPass();
  };

  for (const [path, badge] of [['', 'The RoStory'], ['/ro', 'Echipa The RoStory']]) {
    test(`the site’s own note says it is the site’s (${path || '/'})`, async ({ page, context }) => {
      await serve(context, [note({ user_display_name: 'Editor', by_staff: true })]);
      await toNotes(page, path);
      await expect(page.locator('article', { hasText: 'My grandfather' }).last().locator('.sb-tag')).toHaveText(badge);
    });
  }

  test('editing a note takes the keyboard into it and back', async ({ page, context }) => {
    await signInAs(context, 'reader');
    await serve(context, [note({})]);
    await toNotes(page);
    const edit = page.getByRole('button', { name: 'Edit your note' });
    await edit.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Your note', exact: true }).last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(edit).toBeFocused();
  });
});

test('signing out works even when the server fails', async ({ page, context }) => {
  await signInAs(context, 'reader');
  await context.route('**/auth/v1/logout*', (route) => route.fulfill({ status: 500, json: { msg: 'stand-in failure' } }));
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.locator('.rs-logout').click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => /^sb-.*-auth-token$/.test(key)))).toBe(false);
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/auth/);
});
