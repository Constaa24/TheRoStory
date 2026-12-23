/**
 * On-the-fly image resizing for Supabase Storage objects.
 *
 * The bucket holds originals as the writer uploaded them: 63 images averaging
 * 7 MB, the largest 13 MB at 6000x4000. Those were being served to the browser
 * at full size, so an eight-frame visual essay was a ~56 MB page — worse per
 * visit than the films were, because images load on view rather than waiting
 * for a play click.
 *
 * Supabase's render endpoint resizes on request, so nothing has to be
 * re-uploaded and the originals stay untouched for future re-processing.
 * Measured on three real objects totalling 32.6 MB:
 *
 *     width=600   ->  100 KB   (99.7% smaller)
 *     width=1600  ->  571 KB   (98.3% smaller)
 *
 * `format=webp` — the endpoint does NOT negotiate on Accept, so without this
 *   a PNG comes back as a PNG, where `quality` barely applies: the 10 MB PNG
 *   is still 1910 KB at 600px as PNG, and 116 KB as WebP. AVIF was measured
 *   too and came out *larger* than WebP on this material (168 KB vs 116 KB),
 *   so WebP it is. Universal browser support since Safari 14; anything that
 *   can run this ES2020 bundle can decode it.
 *
 * `quality=72` — visually indistinguishable from the original at these
 *   display sizes, and the knee of the size curve.
 */

/** Public object URL prefix. Anything else is left alone. */
const OBJECT_MARKER = '/storage/v1/object/public/';
/** The resizing endpoint that replaces it. */
const RENDER_MARKER = '/storage/v1/render/image/public/';

/** Extensions that must never be routed through the image renderer. */
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i;

/**
 * Whether the renderer can take it: a public storage object that is not
 * already a rendition (re-applying would nest the marker and 404) and not a
 * video's own file (the <video> element needs the real object URL for range
 * requests, and the renderer would reject it anyway).
 */
const isRenderable = (url: string): boolean =>
  url.includes(OBJECT_MARKER) && !url.includes(RENDER_MARKER) && !VIDEO_EXT_RE.test(url);

/**
 * The rendition's address, or the input unchanged when it is anything other
 * than a transformable storage object: a local asset (`/hero/my-story-study.jpg`), a
 * Google OAuth avatar, a video file, an already-transformed URL, undefined.
 * That pass-through is the whole safety story: every call site can hand this
 * whatever it has. A query the caller already had is kept.
 */
const rendition = (url: string | undefined | null, settings: Record<string, string | number>): string | undefined => {
  if (!url) return undefined;
  if (!isRenderable(url)) return url;
  const [base, existingQuery] = url.replace(OBJECT_MARKER, RENDER_MARKER).split('?');
  const params = new URLSearchParams(existingQuery);
  for (const [key, value] of Object.entries({ quality: 72, format: 'webp', ...settings })) params.set(key, String(value));
  return `${base}?${params.toString()}`;
};

/** Widths of a whole picture, uncropped. */
export const IMAGE_WIDTHS = {
  /** The Atlas's story card, the editors' previews, frames on a phone. */
  card: 800,
  /** Frames and film posters on a phone with a fine screen. */
  medium: 1200,
  /** Visual-essay frames and film posters on a computer. */
  feature: 1600,
} as const;

export type ImageSurface = keyof typeof IMAGE_WIDTHS;

/**
 * The whole picture at one width.
 *
 * `resize=contain` is NOT optional, and not the default. Supabase defaults to
 * `cover`, which with a width and no height returns 600x4000 from a 6000x4000
 * source: it scales the width and leaves the height alone, squashing the
 * image. `contain` gives the correct 600x400.
 */
export const storageImage = (url: string | undefined | null, surface: ImageSurface): string | undefined =>
  rendition(url, { width: IMAGE_WIDTHS[surface], resize: 'contain' });

/**
 * A `srcset` of the whole picture, for an image whose slot changes with the
 * screen. Pair it with `sizes`. Undefined for anything the renderer can't
 * resize, so `srcSet={…}` then simply drops out.
 */
export const storageSrcSet = (url: string | undefined | null, surfaces: ImageSurface[]): string | undefined =>
  url && isRenderable(url)
    ? surfaces.map((s) => `${storageImage(url, s)} ${IMAGE_WIDTHS[s]}w`).join(', ')
    : undefined;

/** The frames that crop their picture (object-fit: cover): height over width. */
const SHAPES = {
  /** Story cards, 4:5. */
  card: 5 / 4,
  /** The small arches beside a line: search, "Just added", the desk. */
  thumb: 6 / 5,
  /** The picture beside a text story's title. */
  cover: 4.6 / 4,
  /** The newest story on the home page, 5:4. */
  lead: 4 / 5,
  /** Profile pictures, in a circle. */
  avatar: 1,
} as const;

type ImageShape = keyof typeof SHAPES;

/**
 * A picture cut to the shape of its frame, `width` wide.
 *
 * Most covers are wide pictures in upright frames. Sent whole, an 800px-wide
 * one is only 450px tall, and the browser stretched that to fill a card twice
 * as tall: soft on every phone, and half of what was downloaded lay outside
 * the frame. The renderer cuts from the centre, as object-fit does, so the
 * reader sees the same part of the picture, sharp.
 */
export const storageCrop = (url: string | undefined | null, width: number, shape: ImageShape): string | undefined =>
  rendition(url, { width, height: Math.round(width * SHAPES[shape]), resize: 'cover' });

/** The same at several widths, for `srcset`. Undefined when there is nothing to resize. */
export const storageCropSet = (url: string | undefined | null, widths: number[], shape: ImageShape): string | undefined =>
  url && isRenderable(url)
    ? widths.map((w) => `${storageCrop(url, w, shape)} ${w}w`).join(', ')
    : undefined;

/** Open Graph card dimensions. Every major platform targets 1.91:1. */
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

/**
 * The og:image rendition: cropped to exactly 1200x630, which PageHead also
 * declares. Social bots were being handed the raw poster, 7.2 MB for the
 * story measured, against a ceiling of 8 MB at Facebook and 5 MB at X, so
 * the larger covers would have made cards with no image at all.
 *
 * `format=origin`, not webp. WebP would be 45 KB against 1233 KB, but OG
 *   images are fetched once per share by a crawler rather than by every
 *   reader, so the bytes barely matter, while WebP support across every
 *   scraper (LinkedIn in particular) is not something worth betting a share
 *   card on. 1233 KB is inside every platform's limit but WhatsApp's: its
 *   cards come from middleware.ts, which gives it a smaller picture.
 */
export const storageOgImage = (url: string | undefined | null): string | undefined =>
  rendition(url, { width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, resize: 'cover', quality: 75, format: 'origin' });
