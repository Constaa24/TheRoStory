import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeClient, step } from '@/test/fake-client';
import type { StoryInput } from './save-story';

const db = fakeClient();
vi.mock('./client', () => ({ supabase: { from: (table: string) => db.from(table) } }));
const { createArticle, previewArticle, StoryChangedError, updateArticle } = await import('./save-story');
const { NoRowChangedError } = await import('./rows');

const story: StoryInput = {
  type: 'text',
  subtype: 'essay',
  titleEn: '  The Salt Mine ',
  titleRo: 'Salina',
  contentEn: 'One|||CHAPTER|||Two',
  contentRo: 'Unu|||CHAPTER|||Doi',
  categoryId: 'cat_1',
  isPublished: false,
  location: ' Cluj ',
  mediaUrl: null,
  placeDate: { lat: 46.77, lng: 23.6, placeNameEn: ' Turda ', placeNameRo: '', yearStart: 1900, yearEnd: null, eraLabelEn: null, eraLabelRo: null, timeless: false },
  note: { en: ' Why ', ro: '' },
};
const TIME = '2026-12-01T07:00:00.000Z';
/** What a request wrote. */
const sent = (i: number, how: 'insert' | 'update') => step(db.asked[i], how)![0] as Record<string, unknown>;

beforeEach(() => {
  db.asked.length = 0;
  db.reply = () => ({ data: [{ id: 'art_1' }] });
});

describe('a first save', () => {
  it('writes the whole story under its author, tidied up', async () => {
    await createArticle(story, 'art_1', 'u1');
    expect(sent(0, 'insert')).toMatchObject({
      id: 'art_1', user_id: 'u1', type: 'text', subtype: 'essay', title_en: 'The Salt Mine', content_ro: 'Unu|||CHAPTER|||Doi',
      location: 'Cluj', place_name_en: 'Turda', place_name_ro: null, note_en: 'Why', note_ro: null, is_published: false,
    });
    // The database dates it.
    expect(sent(0, 'insert')).not.toHaveProperty('created_at');
  });

  it('whose answer was lost is repeated as a change, not as a twin', async () => {
    db.reply = (q) => (step(q, 'insert') ? { error: { code: '23505' } } : { data: [{ id: 'art_1' }] });
    await createArticle(story, 'art_1', 'u1');
    expect(sent(1, 'update')).toMatchObject({ title_en: 'The Salt Mine' });
    // Neither its kind nor its author can change.
    expect(sent(1, 'update')).not.toHaveProperty('user_id');
    expect(step(db.asked[1], 'eq')).toEqual(['id', 'art_1']);
  });

  it('that the database refuses is an error', async () => {
    db.reply = () => ({ error: { code: '42501' } });
    await expect(createArticle(story, 'art_1', 'u1')).rejects.toEqual({ code: '42501' });
  });
});

describe('a later save', () => {
  it("only replaces the story that was opened, not someone else's save since", async () => {
    await updateArticle(story, 'art_1', TIME);
    expect(db.asked[0].steps.filter(([n]) => n === 'eq')).toEqual([['eq', 'id', 'art_1'], ['eq', 'updated_at', TIME]]);

    db.reply = (q) => ({ data: step(q, 'update') ? [] : { updated_at: '2026-12-02T09:00:00Z' } });
    await expect(updateArticle(story, 'art_1', TIME)).rejects.toThrow(StoryChangedError);
  });

  it('of a story that is gone says so', async () => {
    db.reply = (q) => ({ data: step(q, 'update') ? [] : null });
    await expect(updateArticle(story, 'art_1', TIME)).rejects.toThrow(NoRowChangedError);
    await expect(updateArticle(story, 'art_1')).rejects.toThrow(NoRowChangedError);
  });

  it('says nothing about a schedule it was not given, and ends one that a published story had', async () => {
    await updateArticle(story, 'art_1');
    await updateArticle({ ...story, publishAt: TIME }, 'art_1');
    await updateArticle({ ...story, publishAt: TIME, isPublished: true }, 'art_1');
    expect(sent(0, 'update')).not.toHaveProperty('publish_at');
    expect(sent(1, 'update').publish_at).toBe(TIME);
    expect(sent(2, 'update').publish_at).toBeNull();
  });
});

describe('the preview', () => {
  const at = { id: 'art_1', createdAt: TIME, userId: 'u1' };

  it('is the story a save would make, as the story page reads it', () => {
    expect(previewArticle(story, at)).toMatchObject({
      id: 'art_1', userId: 'u1', type: 'text', subtype: 'essay', titleEn: 'The Salt Mine', titleRo: 'Salina',
      contentEn: 'One|||CHAPTER|||Two', categoryId: 'cat_1', location: 'Cluj', isPublished: false, createdAt: TIME,
      lat: 46.77, placeNameEn: 'Turda', yearStart: 1900, noteEn: 'Why',
    });
  });

  it("carries a film's extras, its chapters in the order they are watched", () => {
    const film = previewArticle({
      ...story,
      type: 'video',
      film: { subtitlesEnUrl: 'https://x/en.vtt', subtitlesRoUrl: null, chapters: [{ t: 65, en: 'Later' }, { t: 0, en: 'Start', ro: 'Început' }] },
    }, at);
    expect(film).toMatchObject({ subtitlesEnUrl: 'https://x/en.vtt', subtitlesRoUrl: null });
    expect(film.filmChapters!.map((c) => c.t)).toEqual([0, 65]);
    // Only a written story has a subtype.
    expect(film.subtype).toBeNull();
  });
});
