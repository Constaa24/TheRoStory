import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import middleware, { PAGE_CARDS, excerpt } from './middleware';

const read = (path: string) => readFileSync(path, 'utf8');
const visit = (path: string, userAgent = 'facebookexternalhit/1.1') =>
  middleware(new Request(`https://therostory.com${path}`, { headers: { 'user-agent': userAgent } }));

/** Where each page keeps the title and description its tab shows. */
const SOURCES: Record<string, string[]> = {
  '': ['src/pages/Home.tsx'],
  '/map': ['src/components/atlas/copy.ts'],
  '/categories': ['src/pages/Categories.tsx'],
  '/my-story': ['src/pages/MyStory.tsx'],
  '/support': ['src/pages/Support.tsx'],
  '/contact-us': ['src/hooks/use-language.tsx'],
  '/privacy': ['src/pages/Privacy.tsx'],
  '/terms': ['src/pages/Terms.tsx'],
};

describe('share cards (middleware.ts)', () => {
  it.each(Object.keys(PAGE_CARDS))('says what the page itself says: "%s"', (path) => {
    const source = SOURCES[path].map(read).join('\n');
    for (const lang of ['en', 'ro'] as const) {
      expect(source).toContain(PAGE_CARDS[path][lang].title);
      expect(source).toContain(PAGE_CARDS[path][lang].description);
    }
  });

  // Google, Facebook and WhatsApp cut a longer one off.
  it.each(Object.keys(PAGE_CARDS))('is short enough to be shown whole: "%s"', (path) => {
    for (const lang of ['en', 'ro'] as const) expect(PAGE_CARDS[path][lang].description.length).toBeLessThanOrEqual(160);
  });

  it('answers a preview bot in the language of the address', async () => {
    const ro = await (await visit('/ro'))!.text();
    expect(ro).toContain('<html lang="ro">');
    expect(ro).toContain('Povești din România');
    expect(ro).toContain('<link rel="canonical" href="https://therostory.com/ro" />');
    expect(await (await visit('/support/'))!.text()).toContain('Become a supporter');
    expect(await (await visit('/ro/terms'))!.text()).toContain('Termeni și Condiții');
  });

  describe('for a story or a shelf', () => {
    const STORAGE = 'https://x.supabase.co/storage/v1';
    const story = {
      id: 'art_1', title_en: 'The "Iron" <Bridge>', title_ro: 'Podul de fier', content_en: '# One\n\nIt *rains*.', content_ro: 'Plouă.',
      type: 'text', subtype: null, media_url: `${STORAGE}/object/public/articles/a.jpg`, poster_url: null, media_urls: null,
      created_at: '2026-01-02T00:00:00Z', updated_at: null,
    };
    const asked = vi.fn<(url: string) => Promise<Response>>();
    const answer = (rows: unknown, status = 200) => asked.mockResolvedValueOnce(new Response(JSON.stringify(rows), { status }));

    beforeEach(() => {
      asked.mockReset();
      vi.stubGlobal('fetch', asked);
      vi.stubEnv('VITE_SUPABASE_URL', 'https://x.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public');
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

    it('carries its own title, first words and picture, cut to the card', async () => {
      answer([story]);
      const html = await (await visit('/article/art_1'))!.text();
      expect(html).toContain('<meta property="og:title" content="The &quot;Iron&quot; &lt;Bridge&gt;" />');
      expect(html).toContain('<meta property="og:description" content="It rains." />');
      expect(html).toContain(`<meta property="og:image" content="${STORAGE}/render/image/public/articles/a.jpg?width=1200&amp;height=630`);
      expect(html).toContain('<meta property="article:published_time" content="2026-01-02T00:00:00Z" />');
      expect(html).toContain('<meta property="article:modified_time" content="2026-01-02T00:00:00Z" />');
      expect(asked.mock.calls[0][0]).toContain('is_published=eq.true');
    });

    // It shows no picture over 600 KB, and the large ones weigh up to 1.7 MB.
    it('gives WhatsApp a smaller picture, and says so', async () => {
      answer([story]);
      const html = await (await visit('/article/art_1', 'WhatsApp/2.22.20.72 A'))!.text();
      expect(html).toContain(`<meta property="og:image" content="${STORAGE}/render/image/public/articles/a.jpg?width=600&amp;height=315&amp;`);
      expect(html).toContain('<meta property="og:image:width" content="600" />');
      expect(html).toContain('<meta property="og:image:height" content="315" />');
      // The site's own picture has one size, whoever asks.
      expect(await (await visit('/ro/support', 'WhatsApp/2.22.20.72 A'))!.text()).toContain('<meta property="og:image:width" content="1200" />');
    });

    it('speaks the language of the address, or the one the story has', async () => {
      answer([story]);
      const ro = await (await visit('/ro/article/art_1'))!.text();
      expect(ro).toContain('<html lang="ro">');
      expect(ro).toContain('<h1>Podul de fier</h1>');
      expect(ro).toContain('Citește povestea pe The RoStory');
      expect(ro).toContain('<link rel="canonical" href="https://therostory.com/ro/article/art_1" />');
      answer([{ ...story, title_ro: null, content_ro: '' }]);
      expect(await (await visit('/ro/article/art_1'))!.text()).toContain('og:description" content="It rains."');
    });

    it('quotes a poem line by line', async () => {
      answer([{ ...story, subtype: 'poetry', content_en: 'Vezi, rândunelele se duc,\nSe scutur frunzele de nuc' }]);
      expect(await (await visit('/article/art_1'))!.text()).toContain('content="Vezi, rândunelele se duc, / Se scutur frunzele de nuc"');
    });

    it.each([
      'Short.',
      '# The first stones\nWhen Brașov was still *Kronstadt*.|||CHAPTER|||# The fire\nThen came 1689.',
      `> A quote, ${'and a long line of words '.repeat(12)}`,
      'x'.repeat(300),
      'Vezi, rândunelele se duc,\nSe scutur frunzele de nuc,\n\nS-așează bruma peste vii,\nDe ce nu-mi vii, de ce nu-mi vii? O, vino iar în al meu braț, Să te privesc cu mult nesaț',
    ])('says what the cards on the site say: %#', async (text) => {
      // Not a plain import: the server's files are type-checked without the app's.
      const site = './src/lib/article-utils';
      const { articleExcerpt } = await import(site) as { articleExcerpt: (story: object, language: string, length: number) => string };
      for (const subtype of ['poetry', null]) {
        expect(excerpt(text, 160, subtype === 'poetry')).toBe(articleExcerpt({ contentEn: text, contentRo: '', subtype }, 'en', 160));
      }
    });

    it('never offers a film’s own file as its picture', async () => {
      answer([{ ...story, type: 'video', media_url: `${STORAGE}/object/public/articles/film.mp4` }]);
      expect(await (await visit('/article/art_1'))!.text()).toContain('og:image" content="https://therostory.com/og-image.jpg"');
    });

    it('names a shelf', async () => {
      answer([{ name_en: 'Myths & Legends', name_ro: 'Mituri și Legende' }]);
      expect(await (await visit('/ro/category/cat_1'))!.text()).toContain('<title>Mituri și Legende - The RoStory</title>');
    });

    it('leaves it to the site when there is nothing to say', async () => {
      answer([]);
      expect(await visit('/article/no-such-story')).toBeUndefined();
      answer({ message: 'down' }, 500);
      expect(await visit('/article/art_1')).toBeUndefined();
      asked.mockRejectedValueOnce(new Error('no line'));
      expect(await visit('/category/cat_1')).toBeUndefined();
      expect(await visit('/article/%zz')).toBeUndefined();
      expect(asked).toHaveBeenCalledTimes(3);
    });
  });

  it('leaves people, search engines and unknown pages to the site', async () => {
    expect(await visit('/ro', 'Mozilla/5.0 Chrome/140')).toBeUndefined();
    expect(await visit('/ro', 'Googlebot/2.1')).toBeUndefined();
    expect(await visit('/no-such-page')).toBeUndefined();
    expect(await visit('/constructor')).toBeUndefined();
  });
});
