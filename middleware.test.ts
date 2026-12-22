import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import middleware, { PAGE_CARDS } from './middleware';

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

  it('answers a preview bot in the language of the address', async () => {
    const ro = await (await visit('/ro'))!.text();
    expect(ro).toContain('<html lang="ro">');
    expect(ro).toContain('Povești din România');
    expect(ro).toContain('<link rel="canonical" href="https://therostory.com/ro" />');
    expect(await (await visit('/support/'))!.text()).toContain('Become a contributor');
    expect(await (await visit('/ro/terms'))!.text()).toContain('Termeni și Condiții');
  });

  it('leaves people, search engines and unknown pages to the site', async () => {
    expect(await visit('/ro', 'Mozilla/5.0 Chrome/140')).toBeUndefined();
    expect(await visit('/ro', 'Googlebot/2.1')).toBeUndefined();
    expect(await visit('/no-such-page')).toBeUndefined();
    expect(await visit('/constructor')).toBeUndefined();
  });
});
