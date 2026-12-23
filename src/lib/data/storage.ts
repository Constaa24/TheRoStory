/** The archive's files: pictures, films, subtitles and profile pictures, all in this project's public storage. */
import { say } from '../locale';
import { supabase, supabaseAnonKey, supabaseUrl } from './client';

/**
 * Where every file lives. The site's Content-Security-Policy (vercel.json)
 * loads media from Supabase only, so a story pointing anywhere else would
 * save without complaint and then show a broken picture to every reader.
 */
const STORAGE_PUBLIC_PREFIX = supabaseUrl ? `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/` : '';

/** Whether a media URL is a file in the archive's own storage (empty counts as fine: no media). */
export const isArchiveMediaUrl = (url: string | null | undefined): boolean => {
  const u = (url || '').trim();
  if (!u) return true;
  // Without a configured project (unit tests) only the scheme can be checked.
  return STORAGE_PUBLIC_PREFIX ? u.startsWith(STORAGE_PUBLIC_PREFIX) : /^https:\/\//i.test(u);
};

/** What the editors say beside a pasted link that isn't one of the archive's files. */
export const foreignMediaMessage = (language: 'en' | 'ro'): string =>
  language === 'en'
    ? 'Only files uploaded to the archive can be shown on the site. Upload the file instead of pasting a link to it.'
    : 'Pe site pot apărea doar fișierele încărcate în arhivă. Încarcă fișierul în loc să lipești un link către el.';

/**
 * Best-effort cleanup of a storage object. Used after a user removes media
 * from a draft / replaces an avatar / cancels an upload — without this, the
 * file lingers in the bucket forever.
 *
 * Errors are intentionally swallowed: if the file is already gone or the
 * caller lacks permission, we still want the UI to proceed cleanly.
 */
export const deleteStorageFile = async (bucket: string, path: string): Promise<void> => {
  if (!path) return;
  try {
    // `remove` reports a refusal in its result rather than by throwing.
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) console.warn(`Failed to delete storage file ${bucket}/${path}:`, error.message);
  } catch (error) {
    console.warn(`Failed to delete storage file ${bucket}/${path}:`, error);
  }
};

/**
 * Deletes a story file only if no other story still points at it. The
 * editors invite pasting the link of an uploaded picture, so two stories can
 * share one file; replacing it in one must not take it from the other. Where
 * the check itself fails the file is kept: an orphan is cheaper than a hole.
 * (A writer sees only published stories and their own, so a draft of someone
 * else's is invisible here; the storage sweep remains the backstop.)
 */
export const deleteStorageFileIfUnused = async (bucket: string, path: string, exceptArticleId?: string | null): Promise<void> => {
  if (!path) return;
  try {
    const url = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    let query = supabase
      .from('articles')
      .select('id')
      .or(`media_url.eq."${url}",poster_url.eq."${url}",subtitles_en_url.eq."${url}",subtitles_ro_url.eq."${url}",media_urls.cs.{"${url}"}`)
      .limit(1);
    if (exceptArticleId) query = query.neq('id', exceptArticleId);
    const { data, error } = await query;
    if (error || (data?.length ?? 0) > 0) return;
  } catch {
    return;
  }
  await deleteStorageFile(bucket, path);
};

/**
 * Extracts the in-bucket path from a Supabase public URL of the form
 * `https://<project>.supabase.co/storage/v1/object/public/<bucket>/<path>`.
 * Returns null for unrecognized URL shapes.
 */
export const extractStoragePath = (publicUrl: string, bucket: string): string | null => {
  if (!publicUrl) return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  const tail = publicUrl.slice(idx + marker.length);
  // Strip query / fragment that Supabase sometimes appends for cache-busting.
  const clean = tail.split('?')[0].split('#')[0];
  return clean || null;
};

// -------------------------------------------------------------- uploads

type UploadKind = 'image' | 'video';

const EXTENSIONS: Record<UploadKind, string[]> = {
  image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'],
  video: ['mp4', 'webm', 'mov', 'm4v'],
};

/**
 * Best-effort magic-byte check that the file's *content* matches the kind we
 * expect, not just its (user-controlled) extension and MIME type. Catches
 * honest mistakes like a renamed .exe or a video renamed to .jpg before we
 * spend bandwidth uploading it. Not a security boundary — the client is
 * untrusted; RLS scopes the path and the buckets only ever serve bytes back.
 *
 * Deliberately permissive: unknown-but-plausible container layouts pass
 * rather than blocking a legitimate upload.
 */
const matchesMagicBytes = async (file: File, kind: UploadKind): Promise<boolean> => {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  } catch {
    // Couldn't read the header (transient) — don't block the upload on it.
    return true;
  }
  if (bytes.length < 12) return false;

  const ascii = (start: number, end: number) =>
    String.fromCharCode(...bytes.slice(start, end));
  const boxType = ascii(4, 8);   // ISO-BMFF box type (mp4/mov/m4v/avif)
  const brand = ascii(8, 12);    // ftyp major brand

  const isIsoBmff = ['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip'].includes(boxType);
  // avif/avis are the canonical AVIF brands; some encoders emit the generic
  // HEIF brands mif1/msf1 as the major brand with avif only in the (unread)
  // compatible-brands list — accept those too so valid files aren't rejected.
  const isHeifImageBrand =
    boxType === 'ftyp' && ['avif', 'avis', 'mif1', 'msf1'].includes(brand.toLowerCase());

  if (kind === 'image') {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;            // JPEG
    if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return true;                             // PNG
    if (ascii(0, 4) === 'GIF8') return true;                                                 // GIF
    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return true;                      // WebP
    if (isHeifImageBrand) return true;                                                       // AVIF/HEIF
    return false;
  }

  // video: WebM (EBML) or an ISO base-media container that isn't a HEIF image.
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return true; // WebM
  return isIsoBmff && !isHeifImageBrand;                                                     // MP4/MOV/M4V
};

// Upload ceilings. Exported because the editors render them as guidance next
// to the file picker, and a hardcoded string there is exactly how the UI came
// to promise "500 MB max" for months after the real cap became 150 MB.
// Deriving the label from the constant makes that drift impossible.
//
// These are mirrored by the buckets' own file_size_limit (migration
// 20260818192338), so the limit holds even against a client that skips the
// editor. Change one, change the other.
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

// Deliberately far below what Storage would physically accept. A bucket limit
// is the point past which an upload is rejected; it is not a sensible thing to
// serve. At the old 500 MB this cap let through four films totalling 1.1 GB,
// one of them 397 MB, streamed to phones over mobile data and billed as egress
// on every play. Re-encoded (H.264 CRF 23, 1080p cap, faststart) the same four
// came to 282 MB, the largest 88 MB.
//
// 150 MB leaves comfortable headroom over that 88 MB while making the old
// failure mode impossible. A legitimate film that genuinely exceeds this wants
// re-encoding, not a bigger number. Raising it is a decision about bandwidth
// cost, not a bug fix.
export const MAX_VIDEO_BYTES = 150 * 1024 * 1024; // 150 MB

/**
 * The pictures taken, as a file picker's `accept`. Named one by one rather
 * than image/*: an iPhone then hands over a JPEG instead of its own HEIC,
 * which most browsers can't show.
 */
export const PICTURE_TYPES = 'image/jpeg,image/png,image/webp,image/avif,image/gif';

/** Megabytes, for rendering a cap in the UI. */
export const asMb = (bytes: number): number => Math.round(bytes / (1024 * 1024));

type Uploaded = {
  publicUrl: string;
  /** Path inside the bucket; useful for cleanup on rollback. */
  storagePath: string;
};

type UploadUserFileOptions = {
  /** 'articles' | 'avatars' — the storage bucket to write to. */
  bucket: string;
  /** What the file must be — controls extension allowlist + MIME check. */
  kind: UploadKind;
  /** Authenticated user id. RLS requires the path to live under this folder. */
  userId: string;
  /**
   * Optional segment that is prefixed under the user folder, e.g. 'carousels'.
   * Must already be allowed by the storage RLS policy.
   */
  subfolder?: string;
  /** Max bytes — falls back to a kind-specific default if omitted. */
  maxBytes?: number;
  /** Called with 0–100 as the file goes up. A film takes minutes: say how far along it is. */
  onProgress?: (percent: number) => void;
  /** Stops an upload with `onProgress` on its way; it then fails with an AbortError. */
  signal?: AbortSignal;
};

/**
 * What the storage says of a refusal is technical and in English: it goes to
 * the console, and the person at the page gets a sentence in their language.
 */
const refused = (reason: string): Error => {
  console.error('The storage refused an upload:', reason);
  return new Error(say('The file could not be uploaded. Please try again.', 'Fișierul nu a putut fi încărcat. Încearcă din nou.'));
};

/**
 * supabase-js's own upload request (same address, headers and form), sent
 * with XMLHttpRequest: fetch, which the library uses, can't report how much
 * of a body has gone up.
 */
const uploadWithProgress = async (bucket: string, path: string, file: File, cacheControl: string, onProgress: (percent: number) => void, signal?: AbortSignal): Promise<void> => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error(say('Please sign in again.', 'Autentifică-te din nou.'));
  const form = new FormData();
  form.append('cacheControl', cacheControl);
  form.append('', file);
  await new Promise<void>((resolve, reject) => {
    const interrupted = () => reject(new Error(say('The upload was interrupted. Please check your connection and try again.', 'Încărcarea s-a întrerupt. Verifică-ți conexiunea și încearcă din nou.')));
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${supabaseUrl}/storage/v1/object/${bucket}/${path}`);
    xhr.setRequestHeader('apikey', supabaseAnonKey);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && e.total) onProgress(Math.min(99, Math.floor((e.loaded / e.total) * 100))); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { onProgress(100); resolve(); return; }
      reject(refused(`${xhr.status} ${xhr.responseText.slice(0, 200)}`));
    };
    const stopped = () => reject(new DOMException('The upload was stopped', 'AbortError'));
    xhr.onerror = interrupted;
    xhr.onabort = stopped;
    if (signal?.aborted) { stopped(); return; }
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(form);
  });
};

/**
 * Uploads a film's subtitles: WebVTT text already checked and converted by
 * prepareSubtitleFile (lib/subtitles). Same folder scheme as the film itself,
 * stories/<kind>/<user id>/<random id>, which the storage policies for the
 * articles bucket already cover.
 */
export const uploadSubtitleFile = async (vtt: string, userId: string): Promise<Uploaded> => {
  const path = `stories/subtitles/${userId}/${crypto.randomUUID()}.vtt`;
  const { error } = await supabase.storage
    .from('articles')
    .upload(path, new Blob([vtt], { type: 'text/vtt' }), { contentType: 'text/vtt', cacheControl: '31536000', upsert: false });
  if (error) throw refused(error.message);
  const { data } = supabase.storage.from('articles').getPublicUrl(path);
  return { publicUrl: data.publicUrl, storagePath: path };
};

/**
 * Checks a chosen file (size, kind, extension and first bytes) and uploads it
 * under a random name in the person's own folder. What it throws can be shown
 * as it is: it says what is wrong with the file, in the language of the page.
 */
export const uploadUserFile = async (
  file: File,
  opts: UploadUserFileOptions
): Promise<Uploaded> => {
  const { bucket, kind, userId, subfolder } = opts;

  const maxBytes = opts.maxBytes ?? (kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES);
  if (file.size > maxBytes) {
    const mb = asMb(maxBytes);
    throw new Error(say(`This file is too large (the limit is ${mb} MB).`, `Fișierul este prea mare (limita este ${mb} MB).`));
  }

  // iPhones save photos as HEIC, which browsers cannot show: say what to do
  // rather than "unsupported".
  const rawExtension = (file.name.split('.').pop() || '').toLowerCase();
  if (kind === 'image' && (['heic', 'heif'].includes(rawExtension) || /^image\/hei[cf]/.test(file.type))) {
    throw new Error(say(
      'HEIC photos cannot be shown on the web. Export it as JPEG first (on an iPhone: Settings → Camera → Formats → Most Compatible, or share it as JPEG).',
      'Fotografiile HEIC nu pot fi afișate pe web. Exportă-o mai întâi ca JPEG (pe iPhone: Setări → Cameră → Formate → Cel mai compatibil, sau trimite-o ca JPEG).',
    ));
  }

  if (!file.type.startsWith(`${kind}/`)) throw new Error(say('This kind of file is not supported here.', 'Acest tip de fișier nu este acceptat aici.'));

  if (!EXTENSIONS[kind].includes(rawExtension)) {
    const use = EXTENSIONS[kind].join(', ');
    throw new Error(say(
      `Files ending in .${rawExtension || '?'} are not supported (use ${use}).`,
      `Fișierele cu extensia .${rawExtension || '?'} nu sunt acceptate (folosește ${use}).`,
    ));
  }

  // Extension and MIME type both come from the client; also sniff the first
  // bytes so a mislabeled file fails fast instead of uploading.
  if (!(await matchesMagicBytes(file, kind))) {
    throw new Error(say('The content of this file does not match its type.', 'Conținutul fișierului nu corespunde tipului său.'));
  }

  const id = crypto.randomUUID();

  const path = subfolder
    ? `${subfolder}/${userId}/${id}.${rawExtension}`
    : `${userId}/${id}.${rawExtension}`;

  // Story media are stored under random ids and never overwritten in place,
  // so a year's cache is safe; Supabase's default is an hour. Avatars keep
  // the default, so a deleted account's picture doesn't linger in caches.
  const cacheControl = bucket === 'articles' ? '31536000' : '3600';
  if (opts.onProgress) {
    await uploadWithProgress(bucket, path, file, cacheControl, opts.onProgress, opts.signal);
  } else {
    const { error: uploadError } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, cacheControl });
    if (uploadError) throw refused(uploadError.message);
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { publicUrl: data.publicUrl, storagePath: path };
};
