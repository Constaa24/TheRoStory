/** Readers' notes: under a story, and on their writer's profile. */
import { supabase } from './client';
import { fromRow, fromRows, rowsOf } from './rows';
import type { Article, Comment } from './story';

const PAGE_SIZE = 25;

type NotesPage = { comments: Comment[]; total: number };

const readNotes = async (articleId: string, from: number, to: number): Promise<NotesPage> => {
  const answer = await supabase
    .from('comments')
    .select('*', { count: 'exact' })
    .eq('article_id', articleId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to);
  return { comments: fromRows<Comment>(rowsOf(answer)), total: answer.count ?? 0 };
};

/** One page of a story's notes, newest first; `page` counts from 0. */
export const fetchComments = (articleId: string, page = 0): Promise<NotesPage> =>
  readNotes(articleId, page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

/** The first `pages` pages again, in one request: what is on screen, after a note was added or deleted. */
export const fetchCommentsThroughPage = (articleId: string, pages: number): Promise<NotesPage> =>
  readNotes(articleId, 0, pages * PAGE_SIZE - 1);

/**
 * Posts a note. "refused" is the database's no: nearly always more than five
 * notes in a minute (private.comment_count_last_minute); a suspended account,
 * or a story just taken down, is answered the same way. The writer's name is
 * the database's to fill in.
 */
export const postComment = async (note: Pick<Comment, 'articleId' | 'userId' | 'content'>): Promise<'ok' | 'refused' | 'failed'> => {
  const { error } = await supabase.from('comments').insert({
    id: `cmt_${crypto.randomUUID()}`,
    article_id: note.articleId,
    user_id: note.userId,
    content: note.content,
  });
  if (!error) return 'ok';
  if (error.code === '42501') return 'refused';
  console.error('The note was not posted:', error);
  return 'failed';
};

/** True once it is gone; false when the note wasn't this reader's, or the request failed. */
export const deleteComment = async (id: string, userId: string): Promise<boolean> => {
  const { data, error } = await supabase.from('comments').delete().eq('id', id).eq('user_id', userId).select('id');
  if (error) console.error('The note was not deleted:', error);
  return !!data?.length;
};

export const updateComment = async (id: string, userId: string, content: string): Promise<boolean> => {
  const { data, error } = await supabase.from('comments').update({ content }).eq('id', id).eq('user_id', userId).select('id');
  if (error) console.error('The note was not updated:', error);
  return !!data?.length;
};

/** Asks the editors to look at a note. True if it is flagged (or already was). */
export const flagNote = async (id: string): Promise<boolean> => {
  const { error } = await supabase.from('comment_flags').insert({ comment_id: id });
  if (!error || error.code === '23505') return true;
  console.error('The note was not flagged:', error);
  return false;
};

/** Which of these notes the signed-in reader has already flagged. */
export const fetchMyFlags = async (ids: string[]): Promise<Set<string>> => {
  const { data } = await supabase.from('comment_flags').select('comment_id').in('comment_id', ids);
  return new Set((data ?? []).map((r: { comment_id: string }) => r.comment_id));
};

/** A reader's own note, with the story it was left on (null once that story is no longer published). */
export type ReaderNote = Pick<Comment, 'id' | 'content' | 'createdAt'> & { article: Pick<Article, 'id' | 'titleEn' | 'titleRo'> | null };

/** The notes a reader has left, newest first (their profile's "Your notes"). */
export const fetchReaderNotes = async (userId: string): Promise<ReaderNote[]> => {
  const rows = rowsOf(await supabase
    .from('comments')
    .select('id, content, created_at, articles(id, title_en, title_ro, is_published)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(100));
  return rows.map(({ articles, ...note }) => {
    const story = articles as { is_published: boolean } | null;
    return { ...fromRow<Omit<ReaderNote, 'article'>>(note), article: story?.is_published ? fromRow<Article>(story) : null };
  });
};
