import { test, expect, signInAs, STAND_IN, type BrowserContext, type Page } from './fixtures';

/**
 * The three story editors, used as an editor would: what a stopped save says,
 * pictures and films going up, Undo, and the questions asked before work is
 * lost or goes out. Storage and every write are answered here, so nothing
 * reaches the archive; what would have been sent, saved or deleted is kept
 * for the test to look at.
 */
type Row = Record<string, unknown> & { media_urls?: string[]; media_captions?: { en: string; ro: string }[] };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const picture = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG });
/** Named and begun like an MP4, with nothing in it to play. */
const brokenFilm = { name: 'film.mp4', mimeType: 'video/mp4', buffer: Buffer.concat([Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex'), Buffer.alloc(2048)]) };

const standInArchive = async (context: BrowserContext) => {
  const log = { sent: [] as string[], deleted: [] as string[], saved: [] as Row[] };
  await signInAs(context, 'admin');
  await context.route(`**/storage/v1/**${STAND_IN}**`, (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fulfill({ contentType: 'image/png', body: PNG });
    log.sent.push(decodeURIComponent(new URL(request.url()).pathname.split('/object/articles/')[1]));
    return route.fulfill({ json: { Key: 'stand-in', Id: 'stand-in' } });
  });
  await context.route('**/storage/v1/object/articles', (route) => {
    log.deleted.push(...(route.request().postDataJSON() as { prefixes: string[] }).prefixes);
    return route.fulfill({ json: [] });
  });
  await context.route('**/rest/v1/articles?*', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') {
      // "Does another story use this file?" No.
      if (new URL(request.url()).searchParams.get('or')?.includes('poster_url.eq')) return route.fulfill({ json: [] });
      return route.fallback();
    }
    log.saved.push(request.postDataJSON() as Row);
    return route.fulfill({ json: [{ id: 'x' }] });
  });
  await context.route('**/rest/v1/articles', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    log.saved.push(route.request().postDataJSON() as Row);
    return route.fulfill({ status: 201, body: '' });
  });
  return log;
};

const choose = async (page: Page, button: string | RegExp, files: Parameters<Page['setInputFiles']>[1]) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: button }).click()]);
  await chooser.setFiles(files);
};
const fillDetails = async (page: Page) => {
  await page.getByLabel('Title (English)').fill('The mill');
  await page.getByLabel('Title (Romanian)').fill('Moara');
  await page.getByRole('combobox', { name: 'Shelf' }).click();
  await page.getByRole('option', { name: 'Landmarks' }).click();
};

test('a save that is stopped says why, and leads to each field', async ({ page, context }) => {
  const log = await standInArchive(context);
  await page.goto('/admin/text-story/create');
  await page.getByRole('button', { name: 'Save as draft' }).click();

  const problems = page.getByRole('group', { name: 'Before it can be saved:' });
  await expect(problems).toBeFocused();
  await expect(problems.getByRole('button')).toHaveText([
    'The English title is missing.', 'The Romanian title is missing.', 'Choose a shelf.', 'Write at least one chapter.',
  ]);
  await problems.getByRole('button', { name: 'Choose a shelf.' }).click();
  const shelf = page.getByRole('combobox', { name: 'Shelf' });
  await expect(shelf).toBeFocused();
  await expect(shelf).toBeInViewport();
  await expect(shelf).toHaveAccessibleDescription('Choose a shelf.');

  // The list grows shorter as things are put right, and then goes.
  await fillDetails(page);
  await expect(problems.getByRole('button')).toHaveText(['Write at least one chapter.']);
  await page.getByLabel('English, chapter 1').fill('Once there was a mill.');
  await expect(problems).toHaveCount(0);
  expect(log.saved).toEqual([]);

  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText('Story saved as a draft.')).toBeVisible();
  expect(log.saved).toHaveLength(1);
  expect(log.saved[0]).toMatchObject({ title_en: 'The mill', title_ro: 'Moara', content_en: 'Once there was a mill.', is_published: false });
});

test('pictures are added, put in order, taken off and put back', async ({ page, context }) => {
  const log = await standInArchive(context);
  await page.goto('/admin/carousel-story/create');
  await fillDetails(page);
  await choose(page, /^Add pictures/, [picture('one.png'), picture('two.png')]);
  await expect(page.getByText('2 images uploaded')).toBeVisible();
  const frames = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: /^Frame \d$/ }) });
  await expect(frames).toHaveCount(2);

  // One more, dropped on the box; a drop that misses it is not opened by the browser.
  const dropped = await page.evaluateHandle((b64) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'three.png', { type: 'image/png' }));
    return data;
  }, PNG.toString('base64'));
  const zone = page.getByRole('button', { name: /^Add pictures/ });
  await zone.dispatchEvent('dragover', { dataTransfer: dropped });
  await expect(zone).toHaveAttribute('data-over', '');
  await zone.dispatchEvent('drop', { dataTransfer: dropped });
  await expect(frames).toHaveCount(3);
  expect(await page.evaluate((dataTransfer) =>
    document.querySelector('h1')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer })), dropped)).toBe(false);
  await expect(frames).toHaveCount(3);

  await page.getByLabel('Caption in English, frame 1').fill('First');
  await page.getByLabel('Caption in English, frame 2').fill('Second');
  // Moved, the frame keeps its caption and the keyboard keeps its place.
  await page.getByRole('button', { name: 'Move frame 1 later' }).click();
  await expect(page.getByLabel('Caption in English, frame 2')).toHaveValue('First');
  await expect(page.getByRole('button', { name: 'Move frame 2 later' })).toBeFocused();

  await page.getByRole('button', { name: 'Remove frame 2' }).click();
  await expect(frames).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('Caption in English, frame 2')).toHaveValue('First');
  await page.getByRole('button', { name: 'Remove frame 3' }).click();
  await expect(frames).toHaveCount(2);

  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  const [row] = log.saved;
  expect(row.media_captions).toEqual([{ en: 'Second', ro: '' }, { en: 'First', ro: '' }]);
  expect(row.media_urls!.map((url) => url.split('/public/articles/')[1])).toEqual([log.sent[1], log.sent[0]]);
  // The one taken off for good goes; the two in use stay.
  await expect.poll(() => log.deleted).toEqual([log.sent[2]]);
});

test('a replaced cover is deleted once the story is saved, not before', async ({ page, context }) => {
  const log = await standInArchive(context);
  await page.goto('/admin/text-story/edit/art_1773529789630');
  const link = page.getByLabel('Or paste the link of an uploaded picture');
  const old = (await link.inputValue()).split('/public/articles/')[1];
  await choose(page, 'Replace the cover', picture('new.png'));
  await expect(link).not.toHaveValue(new RegExp(old));
  expect(log.deleted).toEqual([]);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  expect(String(log.saved[0].media_url)).toContain(log.sent[0]);
  await expect.poll(() => log.deleted).toEqual([old]);
});

test('a film can be stopped on its way up, and one that cannot play is said so', async ({ page, context }) => {
  await standInArchive(context);
  let hold = true;
  await context.route(`**/storage/v1/object/articles/stories/videos/**`, (route) => (hold ? undefined : route.fallback()));
  await page.goto('/admin/video-story/create');
  await choose(page, /^Upload the film/, brokenFilm);
  const save = page.getByRole('button', { name: /^Uploading/ });
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'Stop the upload' }).click();
  await expect(page.getByRole('button', { name: /^Upload the film/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save as draft' })).toBeEnabled();

  hold = false;
  await choose(page, /^Upload the film/, brokenFilm);
  await expect(page.getByText('Film uploaded')).toBeVisible();
  await expect(page.getByText(/This browser can't play the film/)).toBeVisible();
  await page.getByRole('button', { name: 'Remove the film' }).click();
  await expect(page.getByRole('button', { name: /^Upload the film/ })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Replace the film' })).toBeVisible();
});

test('leaving with unsaved changes asks first', async ({ page, context }) => {
  await standInArchive(context);
  await page.goto('/admin/text-story/create');
  await page.getByLabel('Title (English)').fill('Not finished');
  await page.getByRole('button', { name: 'Cancel' }).click();
  const question = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await question.getByRole('button', { name: 'Keep editing' }).click();
  await expect(question).toHaveCount(0);
  await expect(page.getByLabel('Title (English)')).toHaveValue('Not finished');

  await page.getByRole('button', { name: 'Back to dashboard' }).click();
  await question.getByRole('button', { name: 'Discard & leave' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('rostory_story_draft:')))).toEqual([]);
});

test('an unfinished story asks before it goes out', async ({ page, context }) => {
  const log = await standInArchive(context);
  await page.goto('/admin/text-story/create');
  await fillDetails(page);
  await page.getByLabel('English, chapter 1').fill('Once.');
  await page.getByRole('radio', { name: 'Published' }).check({ force: true });
  await page.getByRole('button', { name: 'Publish story' }).click();
  const question = page.getByRole('alertdialog', { name: 'A few things are missing.' });
  await expect(question.getByRole('listitem')).toHaveText(['The text in both languages', 'A cover picture', 'A place on the map']);
  await question.getByRole('button', { name: 'Keep editing' }).click();
  expect(log.saved).toEqual([]);

  await page.getByRole('button', { name: 'Publish story' }).click();
  await question.getByRole('button', { name: 'Publish anyway' }).click();
  await expect(page.getByText('Story published.')).toBeVisible();
  expect(log.saved[0]).toMatchObject({ is_published: true });
});

test('a story that cannot be loaded never opens as an empty form', async ({ page, context }) => {
  await standInArchive(context);
  let down = true;
  await context.route('**/rest/v1/articles?*', (route) =>
    (down && route.request().url().includes('art_1773529789630') ? route.fulfill({ status: 500, json: { message: 'stand-in failure' } }) : route.fallback()));
  await page.goto('/admin/text-story/edit/art_1773529789630');
  await expect(page.getByRole('heading', { name: 'The story could not be loaded.' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /^Save/ })).toHaveCount(0);
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByLabel('Title (English)')).toHaveValue('The Casino That Defied the Sea');
});
