import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Article } from '@/lib/data/story';
import { memoryStorage } from '@/test/memory-storage';
import { draftKey, readDraft } from '@/lib/story-draft';
import { textStory, type TextForm } from './text-story';
import { useStoryEditor, type StoryEditor } from './use-story-editor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({
  fetchAnyArticle: vi.fn(), fetchCategories: vi.fn(), createArticle: vi.fn(), updateArticle: vi.fn(),
  uploadUserFile: vi.fn(), deleteStorageFileIfUnused: vi.fn(),
}));
vi.mock('@/lib/data/save-story', async (original) => {
  const { fetchAnyArticle, createArticle, updateArticle } = api;
  return { ...(await original<typeof import('@/lib/data/save-story')>()), fetchAnyArticle, createArticle, updateArticle };
});
vi.mock('@/lib/data/archive', async (original) => ({
  ...(await original<typeof import('@/lib/data/archive')>()), fetchCategories: api.fetchCategories,
}));
vi.mock('@/lib/data/storage', async (original) => {
  const { uploadUserFile, deleteStorageFileIfUnused } = api;
  return { ...(await original<typeof import('@/lib/data/storage')>()), uploadUserFile, deleteStorageFileIfUnused };
});
const auth = vi.hoisted(() => ({ user: { id: 'u1' }, isAdmin: true }));
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/use-language', () => ({ useLanguage: () => ({ language: 'en' }) }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', async (original) => ({ ...(await original<typeof import('react-router-dom')>()), useNavigate: () => navigate }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { StoryChangedError } = await import('@/lib/data/save-story');

const FILES = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/articles/`;
const OLD_COVER = 'u1/old.jpg';
const saved: Article = {
  id: 'a1', userId: 'u1', type: 'text', subtype: 'essay', titleEn: 'The mill', titleRo: 'Moara', contentEn: 'Once', contentRo: 'Odată',
  categoryId: 'c1', location: 'Cluj', mediaUrl: FILES + OLD_COVER, isPublished: false,
  createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-02T10:00:00Z',
} as Article;
const picture = () => new File(['x'], 'new.jpg', { type: 'image/jpeg' });
const deleted = () => api.deleteStorageFileIfUnused.mock.calls.map(([, path]) => path as string);

describe('the story editor', () => {
  let root: Root;
  let open: boolean;
  let editor: StoryEditor<TextForm>;
  const Editor: React.FC<{ id: string | null }> = ({ id }) => {
    editor = useStoryEditor(textStory, id);
    return null;
  };
  const start = async (id: string | null) => {
    root = createRoot(document.createElement('div'));
    open = true;
    await act(async () => root.render(<Editor id={id} />));
  };
  const close = () => {
    if (open) act(() => root.unmount());
    open = false;
  };
  /** Presses Save (or Cancel) and stops at whatever it asks. */
  const press = async (what: 'save' | 'leave') => { await act(async () => { void editor[what](); }); };
  const answer = async (yes: boolean) => { await act(async () => editor.answer(yes)); };
  const upload = async (path: string) => {
    api.uploadUserFile.mockResolvedValueOnce({ publicUrl: FILES + path, storagePath: path });
    let url: string | null = null;
    await act(async () => { url = await editor.uploadPicture(picture()); });
    return url;
  };

  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.values(api).forEach((f) => f.mockReset());
    api.fetchCategories.mockResolvedValue([{ id: 'c1', nameEn: 'Mills', nameRo: 'Mori' }]);
    api.fetchAnyArticle.mockResolvedValue(saved);
    api.createArticle.mockResolvedValue(undefined);
    api.updateArticle.mockResolvedValue(undefined);
    api.deleteStorageFileIfUnused.mockResolvedValue(undefined);
    Object.assign(auth, { user: { id: 'u1' }, isAdmin: true });
    navigate.mockReset();
    [toast, toast.success, toast.error, toast.dismiss].forEach((f) => f.mockReset());
  });
  afterEach(() => {
    close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('opening', () => {
    it('a story that cannot be read is never shown as an empty form', async () => {
      api.fetchAnyArticle.mockRejectedValueOnce(new Error('offline'));
      await start('a1');
      expect(editor.status).toBe('failed');
      await press('save');
      expect(api.updateArticle).not.toHaveBeenCalled();

      await act(async () => editor.retry());
      expect(editor.status).toBe('ready');
      expect(editor.form.titleEn).toBe('The mill');
    });

    it('shelves that cannot be read stop it too: a story needs one', async () => {
      api.fetchCategories.mockRejectedValueOnce(new Error('offline'));
      await start(null);
      expect(editor.status).toBe('failed');
    });

    it.each([
      ['a story that is gone', true, null],
      ['a film in the text editor', true, { ...saved, type: 'video' }],
      ["someone else's story, for a writer", false, { ...saved, userId: 'u2' }],
      ['a published story, for a writer', false, { ...saved, isPublished: true }],
    ])('turns away %s', async (_what, isAdmin, story) => {
      auth.isAdmin = isAdmin;
      api.fetchAnyArticle.mockResolvedValue(story);
      await start('a1');
      expect(navigate).toHaveBeenCalledWith('/admin', { replace: true });
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(editor.status).toBe('loading');
    });
  });

  describe('saving', () => {
    it('says what is missing, only once it was tried, and sends nothing', async () => {
      await start(null);
      expect(editor.problems).toEqual([]);
      await press('save');
      expect(editor.problems.map((p) => p.field)).toEqual(['titleEn', 'titleRo', 'categoryId', 'chapters']);
      expect(editor.stopped).toBe(1);
      expect(api.createArticle).not.toHaveBeenCalled();
      act(() => editor.set({ titleEn: 'The mill' }));
      expect(editor.errorFor('titleEn')).toBeUndefined();
      expect(editor.errorFor('titleRo')).toBeDefined();
    });

    it('sends the whole story, checks it is still the one that was opened, and clears the kept copy', async () => {
      await start('a1');
      act(() => editor.set({ titleEn: 'The old mill' }));
      expect(editor.action).toBe('save');
      await press('save');
      const [sent, id, since] = api.updateArticle.mock.calls[0];
      expect(sent).toMatchObject({ titleEn: 'The old mill', titleRo: 'Moara', isPublished: false, publishAt: null });
      expect([id, since]).toEqual(['a1', '2026-11-02T10:00:00Z']);
      expect(navigate).toHaveBeenCalledWith('/admin');
      close();
      expect(readDraft(draftKey('u1', 'text', 'a1'))).toBeNull();
    });

    it('a new story keeps one id, so a second try never makes a twin', async () => {
      await start(null);
      act(() => editor.set({ titleEn: 'A', titleRo: 'B', categoryId: 'c1', chapters: [{ ...editor.form.chapters[0], en: 'Once' }] }));
      api.createArticle.mockRejectedValueOnce(new Error('The connection was lost.'));
      await press('save');
      expect(toast.error).toHaveBeenCalledWith('The connection was lost.');
      expect(editor.saving).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
      await press('save');
      const [first, second] = api.createArticle.mock.calls.map(([, id, author]) => ({ id, author }));
      expect(first).toEqual({ id: expect.stringMatching(/^art_/), author: 'u1' });
      expect(second).toEqual(first);
      expect(navigate).toHaveBeenCalledWith('/admin');
    });

    it('asks before a story goes out unfinished, and only then', async () => {
      await start('a1');
      act(() => editor.set({ mediaUrl: '', published: true }));
      expect(editor.action).toBe('publish');
      await press('save');
      expect(editor.question).toBe('missing');
      await answer(false);
      expect(api.updateArticle).not.toHaveBeenCalled();
      await press('save');
      await answer(true);
      expect(api.updateArticle.mock.calls[0][0]).toMatchObject({ isPublished: true, publishAt: null });
      expect(toast.success).toHaveBeenCalledWith('Story published.');
    });

    it('a finished story goes out without a question', async () => {
      await start('a1');
      act(() => editor.set({ published: true }));
      await press('save');
      expect(editor.question).toBeNull();
      expect(api.updateArticle).toHaveBeenCalledTimes(1);
    });

    it('a story saved elsewhere since is replaced only if its author says so', async () => {
      await start('a1');
      act(() => editor.set({ titleEn: 'Mine' }));
      api.updateArticle.mockRejectedValue(new StoryChangedError());
      await press('save');
      expect(editor.question).toBe('conflict');
      await answer(false);
      expect(api.updateArticle).toHaveBeenCalledTimes(1);
      expect(editor.saving).toBe(false);
      expect(editor.form.titleEn).toBe('Mine');

      await press('save');
      api.updateArticle.mockResolvedValue(undefined);
      await answer(true);
      expect(api.updateArticle).toHaveBeenLastCalledWith(expect.objectContaining({ titleEn: 'Mine' }), 'a1');
      expect(navigate).toHaveBeenCalledWith('/admin');
    });

    it("a writer's save says nothing about publishing", async () => {
      auth.isAdmin = false;
      await start('a1');
      act(() => editor.set({ titleEn: 'Mine', published: true, publishAt: '2030-01-01T09:00' }));
      await press('save');
      const [sent] = api.updateArticle.mock.calls[0];
      expect(sent.isPublished).toBe(false);
      expect(sent).not.toHaveProperty('publishAt');
    });
  });

  describe('files', () => {
    it('a replaced picture is deleted once the story is saved, not before', async () => {
      await start('a1');
      const url = await upload('u1/new.jpg');
      act(() => editor.set({ mediaUrl: url! }));
      expect(deleted()).toEqual([]);
      await press('save');
      expect(deleted()).toEqual([OLD_COVER]);
      close();
      expect(deleted()).toEqual([OLD_COVER]);
    });

    it('leaving without saving deletes what this visit sent, never what the story shows', async () => {
      await start('a1');
      const url = await upload('u1/new.jpg');
      act(() => editor.set({ mediaUrl: url! }));
      await press('leave');
      expect(editor.question).toBe('leave');
      await answer(false);
      expect(navigate).not.toHaveBeenCalled();
      await press('leave');
      await answer(true);
      close();
      expect(deleted()).toEqual(['u1/new.jpg']);
      expect(readDraft(draftKey('u1', 'text', 'a1'))).toBeNull();
    });

    it('a story closed without an answer keeps its copy, and the pictures in it', async () => {
      await start('a1');
      const [first, second] = [await upload('u1/one.jpg'), await upload('u1/two.jpg')];
      act(() => editor.set({ mediaUrl: first! }));
      act(() => editor.set({ mediaUrl: second! }));
      close();
      expect(readDraft<TextForm>(draftKey('u1', 'text', 'a1'))!.form.mediaUrl).toBe(FILES + 'u1/two.jpg');
      expect(deleted()).toEqual(['u1/one.jpg']);

      // The next visit is offered it, and owns its picture from then on.
      api.deleteStorageFileIfUnused.mockClear();
      await start('a1');
      expect(editor.offer).not.toBeNull();
      act(() => editor.restoreOffer());
      expect(editor.form.mediaUrl).toBe(FILES + 'u1/two.jpg');
      await press('leave');
      await answer(true);
      close();
      expect(deleted()).toEqual(['u1/two.jpg']);
    });

    it('a picture still on its way when the editor closes is not left behind', async () => {
      await start('a1');
      let arrive = (_: { publicUrl: string; storagePath: string }) => {};
      api.uploadUserFile.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve; }));
      let url: string | null | undefined;
      await act(async () => { void editor.uploadPicture(picture()).then((u) => { url = u; }); });
      expect(editor.uploading).toBe(true);
      close();
      await act(async () => arrive({ publicUrl: `${FILES}u1/late.jpg`, storagePath: 'u1/late.jpg' }));
      expect(url).toBeNull();
      expect(deleted()).toEqual(['u1/late.jpg']);
    });

    it('Undo puts a removed picture back, and closing takes the offer away', async () => {
      await start('a1');
      const was = editor.form.mediaUrl;
      act(() => {
        editor.set({ mediaUrl: '' });
        editor.offerUndo('Cover removed', () => editor.set({ mediaUrl: was }));
      });
      const [message, { action }] = toast.mock.calls[0] as unknown as [string, { action: { label: string; onClick: () => void } }];
      expect([message, action.label]).toEqual(['Cover removed', 'Undo']);
      act(() => action.onClick());
      expect(editor.form.mediaUrl).toBe(was);
      close();
      expect(toast.dismiss).toHaveBeenCalled();
      expect(deleted()).toEqual([]);
    });
  });
});
