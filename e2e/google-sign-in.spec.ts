import { createHash } from 'node:crypto';
import { test, expect, STAND_IN, type BrowserContext, type Page } from './fixtures';

/**
 * Google sign-in through the site's own address (src/lib/google-sign-in.ts).
 * That route exists only on therostory.com, so the local build is served
 * under that name here; Google and Supabase Auth are both stand-ins, and
 * nothing reaches the real ones.
 */
const SITE = 'https://therostory.com';
const TOKEN = 'stand-in-google-token';

test.use({ serviceWorkers: 'block' });
test.skip(!!process.env.E2E_BASE_URL, 'serves the local build under the live name');

const setUp = async (context: BrowserContext, baseURL: string, answer: (asked: URLSearchParams) => string) => {
  const seen = { google: [] as URLSearchParams[], exchanges: [] as Record<string, string>[], leaks: [] as string[] };

  await context.route(`${SITE}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/_vercel/')) return route.fulfill({ status: 404, body: '' });
    await route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
  });
  await context.route('https://accounts.google.com/**', async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    seen.google.push(asked);
    const back = `${asked.get('redirect_uri')}#${answer(asked)}`;
    await route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
  });
  await context.route('**/auth/v1/**', async (route) => {
    const request = route.request();
    if (!request.url().includes('grant_type=id_token')) return route.fulfill({ status: 401, json: { message: 'not in this test' } });
    seen.exchanges.push(request.postDataJSON());
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    await route.fulfill({ json: {
      access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: STAND_IN, exp, role: 'authenticated' })}.sig`,
      refresh_token: 'stand-in', token_type: 'bearer', expires_in: 3600, expires_at: exp,
      user: {
        id: STAND_IN, aud: 'authenticated', role: 'authenticated', email: 'reader@example.com', email_confirmed_at: '2026-01-01T00:00:00Z',
        app_metadata: { provider: 'google' }, user_metadata: { full_name: 'Reader' }, created_at: '2026-01-01T00:00:00Z',
      },
    } });
  });
  await context.route(/\/rest\/v1\/(user_roles|profiles|favorites)/, (route) => {
    const url = route.request().url();
    return route.fulfill({ json: url.includes('user_roles') ? { role: 'reader' } : url.includes('profiles') ? { id: STAND_IN, display_name: 'Reader', avatar_url: null } : [] });
  });
  // The token may go to Supabase's sign-in and nowhere else.
  context.on('request', (request) => {
    if (request.url().includes('grant_type=id_token')) return;
    if (request.url().split('#')[0].includes(TOKEN) || (request.postData() ?? '').includes(TOKEN)) seen.leaks.push(request.url());
  });
  return seen;
};

const signedIn = () => Object.keys(localStorage).some((key) => /^sb-.*-auth-token$/.test(key));

/** Every page heading shown on the way: the callback page's lasts under a second. */
const recordHeadings = (page: Page) => page.addInitScript(() => {
  new MutationObserver(() => {
    const heading = document.querySelector('h1')?.textContent;
    if (!heading) return;
    const seen = JSON.parse(sessionStorage.getItem('e2e_headings') ?? '[]') as string[];
    if (seen.at(-1) !== heading) sessionStorage.setItem('e2e_headings', JSON.stringify([...seen, heading]));
  }).observe(document, { childList: true, subtree: true, characterData: true });
});

// A request still being answered when a test ends is not a failure of the test.
test.afterEach(async ({ context }) => { await context.unrouteAll({ behavior: 'ignoreErrors' }); });

for (const { prefix, button, heading } of [
  { prefix: '', button: 'Continue with Google', heading: 'Signed in' },
  { prefix: '/ro', button: 'Continuă cu Google', heading: 'Autentificat' },
]) {
  test(`Google sign-in answers on our own address (${prefix || '/'})`, async ({ context, page, baseURL }) => {
    const seen = await setUp(context, baseURL!, (asked) => `state=${asked.get('state')}&id_token=${TOKEN}&authuser=0`);
    // From the sign-in page, having come from the shelves.
    await page.addInitScript(() => { if (location.pathname.endsWith('/auth')) sessionStorage.setItem('rostory_return_to', '/categories'); });
    await recordHeadings(page);
    const visited: string[] = [];
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) visited.push(frame.url()); });
    await page.goto(`${SITE}${prefix}/auth`);
    await page.getByRole('main').getByRole('button', { name: button }).click();

    await page.waitForURL(`${SITE}${prefix}/categories`);
    // The answer is taken out of the address before anything else happens.
    expect(visited).toContain(`${SITE}${prefix}/auth/callback`);
    expect(await page.evaluate(() => sessionStorage.getItem('e2e_headings'))).toContain(`"${heading}"`);
    expect(await page.evaluate(signedIn)).toBe(true);

    expect(seen.google).toHaveLength(1);
    expect(seen.google[0].get('redirect_uri')).toBe(`${SITE}${prefix}/auth/callback`);
    expect(seen.exchanges).toHaveLength(1);
    expect(seen.exchanges[0]).toMatchObject({ provider: 'google', id_token: TOKEN });
    expect(createHash('sha256').update(seen.exchanges[0].nonce).digest('hex')).toBe(seen.google[0].get('nonce'));

    expect(seen.leaks).toEqual([]);
    expect(await page.evaluate(() => sessionStorage.getItem('rostory_google_sign_in'))).toBeNull();
  });
}

test('cancelling at Google says so and signs no one in', async ({ context, page, baseURL }) => {
  const seen = await setUp(context, baseURL!, (asked) => `error=access_denied&state=${asked.get('state')}`);
  await page.goto(`${SITE}/auth`);
  await page.getByRole('main').getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText('Access was denied. Please try signing in again.')).toBeVisible();
  expect(seen.exchanges).toHaveLength(0);
  expect(await page.evaluate(signedIn)).toBe(false);
});

test("a sign-in link someone else made is refused", async ({ context, page, baseURL }) => {
  const seen = await setUp(context, baseURL!, () => '');
  await page.goto(`${SITE}/auth/callback#state=theirs&id_token=${TOKEN}`);
  await expect(page.getByText("Google sign-in didn't complete. Please try again.")).toBeVisible();
  expect(seen.exchanges).toHaveLength(0);
  expect(page.url()).toBe(`${SITE}/auth/callback`);
  expect(await page.evaluate(signedIn)).toBe(false);
});

test('elsewhere, sign-in still goes through Supabase', async ({ context, page }) => {
  let asked = '';
  await context.route('**/auth/v1/authorize**', (route) => { asked = route.request().url(); return route.fulfill({ contentType: 'text/html', body: 'Supabase' }); });
  await page.goto('/auth');
  await page.getByRole('main').getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByText('Supabase')).toBeVisible();
  expect(new URL(asked).searchParams.get('provider')).toBe('google');
});
