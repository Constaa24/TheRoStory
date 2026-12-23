import { describe, it, expect } from 'vitest';
import {
  storageCrop,
  storageCropSet,
  storageImage,
  storageOgImage,
  storageSrcSet,
  IMAGE_WIDTHS,
  OG_IMAGE_WIDTH,
  OG_IMAGE_HEIGHT,
  type ImageSurface,
} from './image-url';

const OBJECT = 'https://abc.supabase.co/storage/v1/object/public/article-media/picture.jpg';
const RENDER = '/storage/v1/render/image/public/';

/** Query params of a transformed URL, as a plain object. */
const params = (url: string | undefined) =>
  Object.fromEntries(new URLSearchParams(url!.split('?')[1]));

describe('storageImage', () => {
  it('routes a storage object through the render endpoint', () => {
    const out = storageImage(OBJECT, 'card')!;
    expect(out).toContain(RENDER);
    expect(out).not.toContain('/storage/v1/object/public/');
  });

  it('always sets resize=contain', () => {
    // Not optional and not the default. Supabase defaults to `cover`, which
    // given a width and no height returns 600x4000 from a 6000x4000 source —
    // every picture on the site vertically squashed.
    for (const surface of Object.keys(IMAGE_WIDTHS) as ImageSurface[]) {
      expect(params(storageImage(OBJECT, surface)).resize).toBe('contain');
    }
  });

  it('always sets format=webp', () => {
    // The endpoint does not negotiate on Accept. Without this a 10 MB PNG
    // comes back as a 1910 KB PNG instead of a 116 KB WebP, and `quality`
    // barely applies.
    for (const surface of Object.keys(IMAGE_WIDTHS) as ImageSurface[]) {
      expect(params(storageImage(OBJECT, surface)).format).toBe('webp');
    }
  });

  it('requests the width for the surface', () => {
    expect(params(storageImage(OBJECT, 'card')).width).toBe('800');
    expect(params(storageImage(OBJECT, 'medium')).width).toBe('1200');
    expect(params(storageImage(OBJECT, 'feature')).width).toBe('1600');
  });

  describe('passes through anything that is not a transformable storage object', () => {
    it('local assets', () => {
      // The category artwork and hero images ship from /public.
      expect(storageImage('/categories/cat_history_new.jpg', 'card'))
        .toBe('/categories/cat_history_new.jpg');
      expect(storageImage('/logo.png', 'card')).toBe('/logo.png');
    });

    it('Google OAuth avatars', () => {
      const g = 'https://lh3.googleusercontent.com/a/ACg8ocK=s96-c';
      expect(storageCrop(g, 96, 'avatar')).toBe(g);
    });

    it('data and blob URLs, used for local previews before upload', () => {
      const data = 'data:image/png;base64,iVBORw0KGgo=';
      const blob = 'blob:http://localhost:3000/9f8e-1234';
      expect(storageImage(data, 'card')).toBe(data);
      expect(storageImage(blob, 'card')).toBe(blob);
    });

    it('videos, which need the real object URL for range requests', () => {
      for (const ext of ['mp4', 'webm', 'mov', 'm4v', 'ogv']) {
        const v = `https://abc.supabase.co/storage/v1/object/public/article-media/film.${ext}`;
        expect(storageImage(v, 'feature')).toBe(v);
      }
    });

    it('an already-transformed URL, which would otherwise nest the marker and 404', () => {
      const once = storageImage(OBJECT, 'card')!;
      expect(storageImage(once, 'feature')).toBe(once);
    });

    it('nothing at all', () => {
      expect(storageImage(undefined, 'card')).toBeUndefined();
      expect(storageImage(null, 'card')).toBeUndefined();
      expect(storageImage('', 'card')).toBeUndefined();
    });
  });

  it('preserves a query string the caller already had', () => {
    const withToken = `${OBJECT}?t=cachebust123`;
    const out = params(storageImage(withToken, 'card'));
    expect(out.t).toBe('cachebust123');
    expect(out.width).toBe('800');
    expect(out.resize).toBe('contain');
  });
});

describe('storageOgImage', () => {
  it('crops to exactly the dimensions PageHead declares', () => {
    // PageHead advertises og:image:width 1200 and og:image:height 630. If the
    // rendition does not actually match, a platform that trusts those numbers
    // lays the card out wrong.
    const out = params(storageOgImage(OBJECT));
    expect(out.width).toBe(String(OG_IMAGE_WIDTH));
    expect(out.height).toBe(String(OG_IMAGE_HEIGHT));
  });

  it('crops, with both dimensions given', () => {
    expect(params(storageOgImage(OBJECT)).resize).toBe('cover');
  });

  it('stays in the original format rather than WebP', () => {
    // Share-card scrapers — LinkedIn especially — are not worth betting on
    // WebP support for. The bytes are fetched once per share, not per reader.
    expect(params(storageOgImage(OBJECT)).format).toBe('origin');
  });

  it('is 1.91:1, the aspect every major platform targets', () => {
    expect(OG_IMAGE_WIDTH / OG_IMAGE_HEIGHT).toBeCloseTo(1.905, 2);
  });

  it('passes through non-storage and video URLs like storageImage does', () => {
    expect(storageOgImage('/og-default.jpg')).toBe('/og-default.jpg');
    expect(storageOgImage(undefined)).toBeUndefined();
    const v = 'https://abc.supabase.co/storage/v1/object/public/article-media/film.mp4';
    expect(storageOgImage(v)).toBe(v);
  });
});

describe('storageCrop', () => {
  it("cuts the picture to its frame's shape", () => {
    expect(params(storageCrop(OBJECT, 800, 'card'))).toMatchObject({ width: '800', height: '1000', resize: 'cover', format: 'webp' });
    expect(params(storageCrop(OBJECT, 200, 'thumb'))).toMatchObject({ width: '200', height: '240' });
    expect(params(storageCrop(OBJECT, 1200, 'cover'))).toMatchObject({ width: '1200', height: '1380' });
    expect(params(storageCrop(OBJECT, 1200, 'lead'))).toMatchObject({ width: '1200', height: '960' });
    expect(params(storageCrop(OBJECT, 96, 'avatar'))).toMatchObject({ width: '96', height: '96' });
  });

  it('never asks for cover without a height, which would squash the picture', () => {
    for (const url of storageCropSet(OBJECT, [480, 800], 'card')!.split(', ')) {
      expect(params(url.split(' ')[0]).height).toBeTruthy();
    }
  });

  it('offers each width with its w descriptor, or nothing when there is nothing to resize', () => {
    expect(storageCropSet(OBJECT, [480, 800], 'card')!.split(', ').map((e) => e.split(' ')[1])).toEqual(['480w', '800w']);
    expect(storageCropSet('/hero/my-story-study.jpg', [480], 'card')).toBeUndefined();
    expect(storageCropSet(undefined, [480], 'card')).toBeUndefined();
  });
});

describe('storageSrcSet', () => {
  const all: ImageSurface[] = ['card', 'medium', 'feature'];

  it('offers each requested width, smallest first, with its w descriptor', () => {
    const entries = storageSrcSet(OBJECT, all)!.split(', ').map((e) => e.split(' '));
    expect(entries.map(([, w]) => w)).toEqual(['800w', '1200w', '1600w']);
    for (const [url, w] of entries) {
      expect(url).toContain(RENDER);
      expect(params(url).width).toBe(w.replace('w', ''));
    }
  });

  it('gives nothing to resize for non-storage, video, missing or already-rendered URLs', () => {
    expect(storageSrcSet('/hero/my-story-study.jpg', all)).toBeUndefined();
    expect(storageSrcSet('https://abc.supabase.co/storage/v1/object/public/article-media/film.mp4', all)).toBeUndefined();
    expect(storageSrcSet(undefined, all)).toBeUndefined();
    expect(storageSrcSet(storageImage(OBJECT, 'card'), all)).toBeUndefined();
  });
});
