import { describe, expect, it } from 'vitest';
import { CHAPTER_DELIMITER, type Article } from '@/lib/data/story';
import {
  emptyStory, fromLocalInput, insertAt, moveItem, readStory, reviveStory, scheduleProblem, statusFrom, storyChecklist,
  storyErrors, toLocalInput, writeStory, type StorySpec,
} from './story-form';
import { CHAPTER_MAX, EMPTY_CHAPTER, MAX_CHAPTERS, textStory } from './text-story';
import { visualEssay } from './visual-essay';
import { filmStory } from './film-story';

const FILES = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/articles/u1/`;
const chapters = (...texts: string[]) => texts.join(CHAPTER_DELIMITER);
const article = (fields: Partial<Article>): Article => ({
  id: 'a1', userId: 'u1', type: 'text', titleEn: 'The mill', titleRo: 'Moara', contentEn: '', contentRo: '', categoryId: 'c1',
  isPublished: false, createdAt: '2026-11-01T10:00:00Z', ...fields,
} as Article);
/** The specs differ in their own fields only; these tests look at the shared ones. */
const every = [textStory, visualEssay, filmStory] as unknown as StorySpec<Record<string, unknown>>[];
const fields = (errors: { field: string }[]) => errors.map((e) => e.field);

describe('times', () => {
  it('an instant becomes a datetime-local value and comes back, to the minute', () => {
    const value = toLocalInput('2026-11-14T07:00:42.000Z');
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromLocalInput(value)).toBe('2026-11-14T07:00:00.000Z');
  });

  it('nothing is empty, and what is not a time is null', () => {
    expect(toLocalInput(null)).toBe('');
    expect(toLocalInput(undefined)).toBe('');
    expect(toLocalInput('not a date')).toBe('');
    expect(fromLocalInput('')).toBeNull();
    expect(fromLocalInput('tomorrow-ish')).toBeNull();
  });

  it('published wins; a time makes a draft scheduled', () => {
    expect(statusFrom(true, '2026-12-01T09:00')).toBe('published');
    expect(statusFrom(false, '2026-12-01T09:00')).toBe('scheduled');
    expect(statusFrom(false, '')).toBe('draft');
  });

  it('only a scheduled story can have the wrong time', () => {
    const now = Date.parse('2026-11-13T12:00:00Z');
    const later = toLocalInput('2026-11-14T08:00:00Z');
    const earlier = toLocalInput('2026-11-13T08:00:00Z');
    expect(scheduleProblem(true, earlier, 'en', now)).toBeNull();
    expect(scheduleProblem(false, '', 'en', now)).toBeNull();
    expect(scheduleProblem(false, later, 'en', now)).toBeNull();
    expect(scheduleProblem(false, earlier, 'en', now)).toMatch(/passed/);
    expect(scheduleProblem(false, earlier, 'ro', now)).toMatch(/trecut/);
    expect(scheduleProblem(false, 'garbage', 'en', now)).toMatch(/Choose the day/);
  });
});

describe('lists', () => {
  it('put one in and move one, without touching the list they were given', () => {
    const list = ['a', 'b', 'c'];
    expect(insertAt(list, 1, 'x')).toEqual(['a', 'x', 'b', 'c']);
    expect(insertAt(list, 9, 'x')).toEqual(['a', 'b', 'c', 'x']);
    expect(moveItem(list, 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a']);
    expect(list).toEqual(['a', 'b', 'c']);
  });
});

describe('every story', () => {
  it('opened and saved untouched, sends back what it had', () => {
    const shared = {
      location: 'Cluj', isPublished: false, publishAt: '2026-12-30T07:00:00.000Z', noteEn: 'Why', noteRo: 'De ce',
      lat: 46.77, lng: 23.59, placeNameEn: 'Cluj', placeNameRo: 'Cluj', yearStart: 1873, yearEnd: 1914, isTimeless: false,
    } as Partial<Article>;
    for (const spec of every) {
      const form = readStory(spec, article({ ...shared, type: spec.kind }));
      expect(form.publishAt).toBe(toLocalInput('2026-12-30T07:00:00.000Z'));
      expect(writeStory(spec, form)).toMatchObject({
        type: spec.kind, titleEn: 'The mill', titleRo: 'Moara', categoryId: 'c1', location: 'Cluj', note: { en: 'Why', ro: 'De ce' },
        placeDate: { lat: 46.77, lng: 23.59, yearStart: 1873, yearEnd: 1914, timeless: false },
      });
    }
  });

  it('a published story carries no time of its own', () => {
    for (const spec of every) {
      expect(readStory(spec, article({ isPublished: true, publishAt: '2026-11-01T10:00:00Z' })).publishAt).toBe('');
    }
  });

  it('a kept copy comes back whole, whatever it lacks', () => {
    for (const spec of every) {
      expect(reviveStory(spec, {})).toEqual(emptyStory(spec));
      // JSON is how it is kept, and how the editor tells a change from none.
      const form = readStory(spec, article({ location: 'Iași' }));
      expect(JSON.stringify(reviveStory(spec, JSON.parse(JSON.stringify(form))))).toBe(JSON.stringify(form));
    }
  });

  it('an empty one says what is missing, in the order of the page', () => {
    const own = { text: 'chapters', carousel: 'frames', video: 'videoUrl' };
    for (const spec of every) {
      expect(fields(storyErrors(spec, emptyStory(spec), 'en', true))).toEqual(['titleEn', 'titleRo', 'categoryId', own[spec.kind]]);
    }
  });

  it('a time gone by stops an editor, and never a writer, who cannot set it', () => {
    const form = { ...readStory(textStory, article({ contentEn: 'Once' })), publishAt: '2020-01-01T09:00' };
    expect(fields(storyErrors(textStory, form, 'en', true))).toEqual(['publishAt']);
    expect(storyErrors(textStory, form, 'en', false)).toEqual([]);
  });

  it('a place that makes no sense is an error, a missing one only advice', () => {
    const form = readStory(textStory, article({ contentEn: 'Once' }));
    expect(storyChecklist(textStory, form, 'en').pop()).toEqual({ label: 'A place on the map', done: false });
    expect(storyChecklist(textStory, { ...form, location: 'Iași' }, 'en').pop()!.done).toBe(true);
    const nowhere = { ...form, placeDate: { ...form.placeDate, coords: '90, north' } };
    expect(fields(storyErrors(textStory, nowhere, 'en', false))).toEqual(['coords']);
  });
});

describe('a text story', () => {
  const moments = [{ chapter: 0, when_en: '1383', when_ro: '1383', label_en: 'The first stones', label_ro: 'Primele pietre' }, { chapter: 2, when_en: 'Today', when_ro: 'Astăzi' }];
  const saved = article({ contentEn: chapters('One', 'Two', 'Three'), contentRo: chapters('Unu', 'Doi'), moments } as Partial<Article>);

  it('its chapters stand side by side, each with its moment', () => {
    const form = readStory(textStory, saved);
    expect(form.chapters.map((c) => [c.en, c.ro, c.moment.when_en])).toEqual([['One', 'Unu', '1383'], ['Two', 'Doi', ''], ['Three', '', 'Today']]);
  });

  it('empty chapters are left out, and the moments follow their chapters', () => {
    const form = readStory(textStory, saved);
    const [one, , three] = form.chapters;
    const sent = writeStory(textStory, { ...form, chapters: [one, EMPTY_CHAPTER, { ...three, ro: 'Trei' }, EMPTY_CHAPTER] });
    expect(sent.contentEn).toBe(chapters('One', 'Three'));
    expect(sent.contentRo).toBe(chapters('Unu', 'Trei'));
    expect(sent.moments!.map((m) => [m.chapter, m.when_en])).toEqual([[0, '1383'], [1, 'Today']]);
  });

  it('a moment is sent without the spaces and the fields left empty', () => {
    const [one] = readStory(textStory, saved).chapters;
    const sent = writeStory(textStory, { ...readStory(textStory, saved), chapters: [{ ...one, moment: { when_en: ' 1383 ', when_ro: '', label_en: ' ', label_ro: 'Primele pietre' } }] });
    expect(sent.moments).toEqual([{ chapter: 0, when_en: '1383', label_ro: 'Primele pietre' }]);
  });

  it('a story with no moments says so, so old ones are cleared', () => {
    expect(writeStory(textStory, readStory(textStory, article({ contentEn: 'One' }))).moments).toBeNull();
  });

  it('a copy an earlier editor kept opens in this one', () => {
    const kept = {
      titleEn: 'Kept', titleRo: '', categoryId: 'c2', subtype: 'poetry', location: '', mediaUrl: '', published: false, publishAt: '',
      chaptersEn: ['One', 'Two', ''], chaptersRo: ['Unu', '', ''],
      moments: [{ when_en: '1383', when_ro: '', label_en: '', label_ro: '' }, { when_en: '', when_ro: '', label_en: '', label_ro: '' }],
    };
    const form = reviveStory(textStory, kept);
    expect(form).toMatchObject({ titleEn: 'Kept', categoryId: 'c2', subtype: 'poetry', note: { en: '', ro: '' } });
    expect(form.chapters.map((c) => [c.en, c.ro, c.moment.when_en])).toEqual([['One', 'Unu', '1383'], ['Two', '', '']]);
  });

  it('a moment with words but no date is named by its chapter', () => {
    const form = readStory(textStory, article({ contentEn: chapters('One', 'Two') }));
    const worded = [form.chapters[0], { ...form.chapters[1], moment: { ...form.chapters[1].moment, label_en: 'The first stones' } }];
    const [error] = storyErrors(textStory, { ...form, chapters: worded }, 'en', false);
    expect(error).toMatchObject({ field: 'moment-1', message: expect.stringContaining('Chapter 2') });
  });

  it('is finished when every chapter it has is in both languages', () => {
    const text = (en: string, ro: string) => storyChecklist(textStory, readStory(textStory, article({ contentEn: en, contentRo: ro })), 'en')[2];
    expect(text(chapters('One', 'Two'), 'Unu')).toEqual({ label: 'The text in both languages', done: false });
    expect(text(chapters('One', 'Two'), chapters('Unu', 'Doi')).done).toBe(true);
  });

  it('ten full chapters still fit in the database', () => {
    const full = Array.from({ length: MAX_CHAPTERS }, () => ({ ...EMPTY_CHAPTER, en: 'x'.repeat(CHAPTER_MAX) }));
    expect(writeStory(textStory, { ...emptyStory(textStory), chapters: full }).contentEn.length).toBeLessThanOrEqual(200_000);
  });

  it('a picture from somewhere else is refused as soon as it is pasted', () => {
    const form = { ...readStory(textStory, article({ contentEn: 'One' })), mediaUrl: 'https://elsewhere.example/a.jpg' };
    expect(storyErrors(textStory, form, 'en', false)).toEqual([expect.objectContaining({ field: 'mediaUrl', live: true })]);
  });
});

describe('a visual essay', () => {
  const saved = article({ type: 'carousel', mediaUrls: [`${FILES}1.jpg`, `${FILES}2.jpg`], mediaCaptions: [{ en: 'First', ro: 'Prima' }], posterUrl: `${FILES}cover.jpg` });

  it('each caption stays with its picture, also where one is missing', () => {
    const form = readStory(visualEssay, saved);
    expect(form.frames).toEqual([{ url: `${FILES}1.jpg`, en: 'First', ro: 'Prima' }, { url: `${FILES}2.jpg`, en: '', ro: '' }]);
    const sent = writeStory(visualEssay, { ...form, frames: moveItem(form.frames, 1, 0) });
    expect(sent.mediaUrl).toBe(`${FILES}2.jpg`);
    expect(sent.mediaCaptions).toEqual([{ en: '', ro: '' }, { en: 'First', ro: 'Prima' }]);
    expect(visualEssay.files(form)).toEqual([`${FILES}cover.jpg`, `${FILES}1.jpg`, `${FILES}2.jpg`]);
  });

  it('a copy an earlier editor kept opens in this one', () => {
    const form = reviveStory(visualEssay, { titleEn: 'Kept', items: [`${FILES}1.jpg`], mediaCaptions: [{ en: 'First', ro: '' }], posterUrl: '' });
    expect(form.frames).toEqual([{ url: `${FILES}1.jpg`, en: 'First', ro: '' }]);
  });
});

describe('a film', () => {
  const saved = article({
    type: 'video', mediaUrl: `${FILES}film.mp4`, posterUrl: `${FILES}poster.jpg`, subtitlesEnUrl: `${FILES}en.vtt`,
    filmChapters: [{ t: 0, en: 'Dawn', ro: 'Zori' }, { t: 65, en: 'Noon' }],
  } as Partial<Article>);

  it('its chapters read as clock times and go back as seconds', () => {
    const form = readStory(filmStory, saved);
    expect(form.film.chapters.map((c) => c.time)).toEqual(['0:00', '1:05']);
    expect(writeStory(filmStory, form).film).toEqual({
      subtitlesEnUrl: `${FILES}en.vtt`, subtitlesRoUrl: null,
      chapters: [{ t: 0, en: 'Dawn', ro: 'Zori' }, { t: 65, en: 'Noon', ro: undefined }],
    });
    expect(filmStory.files(form).filter(Boolean)).toEqual([`${FILES}film.mp4`, `${FILES}poster.jpg`, `${FILES}en.vtt`]);
  });

  it('a row left empty is ignored; half a row is an error', () => {
    const form = readStory(filmStory, saved);
    const withRow = (row: { time: string; en: string; ro: string }) =>
      storyErrors(filmStory, { ...form, film: { ...form.film, chapters: [...form.film.chapters, row] } }, 'en', false);
    expect(withRow({ time: '', en: '', ro: '' })).toEqual([]);
    expect(withRow({ time: 'soon', en: 'Dusk', ro: '' })[0]).toMatchObject({ field: 'film-chapter-2', message: expect.stringContaining('1:05') });
    expect(withRow({ time: '2:00', en: '', ro: '' })[0]).toMatchObject({ field: 'film-chapter-2', message: 'Chapter 3 needs a title.' });
  });
});
