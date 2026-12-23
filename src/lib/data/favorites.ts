/** A reader's own shelf. */
import { cardWithText, withText } from './archive';
import { supabase } from './client';
import { rowsOf, type Row } from './rows';
import type { ArticleCard } from './story';

/**
 * Puts a story on the reader's shelf, or takes it off: true when it is on it
 * now. One step in the database (toggle_favorite), so two quick taps can't
 * cross each other.
 */
export const toggleFavorite = async (articleId: string): Promise<boolean> => {
  const { data, error } = await supabase.rpc('toggle_favorite', { p_article_id: articleId });
  if (error) throw error;
  return data === true;
};

/** The ids alone, for the hearts. */
export const fetchFavoriteIds = async (userId: string): Promise<string[]> =>
  rowsOf(await supabase.from('favorites').select('article_id').eq('user_id', userId)).map((r) => r.article_id as string);

/** The stories themselves, last saved first. One unpublished since is left out: its page would be a 404. */
export const fetchUserFavorites = async (userId: string): Promise<ArticleCard[]> =>
  withText(rowsOf(await supabase
    .from('favorites')
    .select(`articles!inner(${cardWithText()})`)
    .eq('user_id', userId)
    .eq('articles.is_published', true)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })).map((r) => r.articles as Row));
