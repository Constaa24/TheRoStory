import { test as base, type BrowserContext } from '@playwright/test';

/**
 * The suite reads the live archive. Every test opens the site afresh, so a
 * full run used to ask production for the same shelves, stories and pictures
 * about 8,000 times. Each worker now asks once and answers the repeats
 * itself. Only reads are kept (rows and pictures); anything else goes on to
 * the network, or to the routes a test sets up itself. Those come first:
 * Playwright runs the newest route first, and they pass on with fallback().
 *
 * Against a deployment (E2E_BASE_URL) nothing is kept: that run is there to
 * check the real thing.
 */
type Kept = { status: number; headers: Record<string, string>; body: Buffer };

const ARCHIVE = /\.supabase\.co\/(?:rest\/v1\/|storage\/v1\/render\/image\/)/;

export const test = base.extend<{ archive: void }, { kept: Map<string, Promise<Kept>> }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires the destructuring
  kept: [async ({}, use) => { await use(new Map()); }, { scope: 'worker' }],
  archive: [async ({ context, kept }, use) => {
    // A test's visit is not a reader's.
    await context.route('**/functions/v1/increment-view', (route) => route.fulfill({ json: { success: true } }));
    if (!process.env.E2E_BASE_URL) {
      await context.route(ARCHIVE, async (route) => {
        const request = route.request();
        if (request.method() !== 'GET') return route.fallback();
        const h = request.headers();
        // What changes the answer: who asks, how many rows, in what shape.
        const key = [request.url(), h.authorization, h.accept, h.prefer, h.range].join('\n');
        let answer = kept.get(key);
        if (!answer) {
          answer = route.fetch().then(async (response) => {
            const headers = { ...response.headers() };
            // The body is kept decoded, so these no longer describe it.
            delete headers['content-encoding'];
            delete headers['content-length'];
            return { status: response.status(), headers, body: await response.body() };
          });
          kept.set(key, answer);
          // A failure isn't kept, so a hiccup is asked again.
          answer.then((a) => { if (a.status >= 400) kept.delete(key); }, () => kept.delete(key));
        }
        try {
          await route.fulfill(await answer);
        } catch {
          // The page closed first, or the first asker's did.
          await route.fallback().catch(() => {});
        }
      });
    }
    await use();
    // A request still being answered when a test ends is not a failure of the
    // test. Offline first: without its routes, a page would ask the real site.
    await context.setOffline(true);
    for (const asked of [...context.pages(), context]) await asked.unrouteAll({ behavior: 'ignoreErrors' });
  }, { auto: true }],
});

export { expect, type BrowserContext, type Page } from '@playwright/test';

export const STAND_IN = '00000000-0000-4000-8000-0000000000e2';

/**
 * Signs a stand-in person in. Supabase Auth, their role and their profile are
 * answered here, the archive is read as a visitor, and anything that would
 * write is answered here too: no test changes the database.
 */
export const signInAs = async (
  context: BrowserContext,
  role: 'admin' | 'writer' | 'reader',
  { failFirstRoleLookup = false } = {},
) => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = {
    id: STAND_IN, aud: 'authenticated', role: 'authenticated', email: 'editor@example.com',
    email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
  };
  const session = {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: STAND_IN, exp, role: 'authenticated' })}.sig`,
    refresh_token: 'stand-in', token_type: 'bearer', expires_in: 3600, expires_at: exp, user,
  };
  await context.addInitScript((s) => {
    try {
      // Once per tab, so signing out lasts.
      if (sessionStorage.getItem('e2e_signed_in')) return;
      sessionStorage.setItem('e2e_signed_in', '1');
      localStorage.setItem('sb-onenyxkwpeayxewbiuvs-auth-token', JSON.stringify(s));
    } catch { /* no storage */ }
  }, session);
  await context.route('**/auth/v1/**', (route) =>
    route.request().url().includes('/logout') ? route.fulfill({ status: 204, body: '' }) : route.fulfill({ json: user }));
  // The functions answer for a site with one person and nothing to clean up.
  await context.route('**/functions/v1/**', (route) => {
    const { action, page, perPage, bucket } = JSON.parse(route.request().postData() || '{}');
    const self = {
      id: STAND_IN, email: user.email, displayName: 'Editor', avatarUrl: '', role, createdAt: user.created_at, emailVerified: true, suspended: false,
    };
    return route.fulfill({
      json: action === 'getUsers' ? { users: [self], page, perPage, total: 1, hasMore: false }
        : action === 'listOrphanedMedia' ? { bucket, count: 0, totalBytes: 0, files: [] }
          : {},
    });
  });
  let roleLookups = 0;
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.includes('/rest/v1/user_roles')) {
      roleLookups += 1;
      if (failFirstRoleLookup && roleLookups === 1) return route.fulfill({ status: 500, json: { message: 'stand-in failure' } });
      return route.fulfill({ json: { role } });
    }
    if (url.includes('/rest/v1/profiles')) return route.fulfill({ json: { id: STAND_IN, display_name: 'Editor', avatar_url: null } });
    if (url.includes('/rest/v1/favorites')) return route.fulfill({ json: [] });
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fulfill({ status: 204, body: '' });
    // The stand-in token is no key: read the archive as a visitor.
    return route.fallback({ headers: { ...req.headers(), authorization: `Bearer ${req.headers().apikey}` } });
  });
};
