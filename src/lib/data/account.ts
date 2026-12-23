/** What a reader can do with their own account. */
import { say } from '../locale';
import { supabase } from './client';
import { askAdminApi, invokeAsUser } from './functions';

/** Saves the reader's name or picture (null takes the picture off). */
export const updateOwnProfile = async (userId: string, changes: { display_name: string } | { avatar_url: string | null }): Promise<void> => {
  const { data, error } = await supabase
    .from('profiles')
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq('id', userId)
    .select('id');
  if (error) throw error;
  // An update that matched no row isn't a save, whatever the status says.
  if (!data?.length) throw new Error(say('It could not be saved. Please try again.', 'Nu a putut fi salvat. Te rugăm să încerci din nou.'));
};

/** Deletes the account and everything it holds. */
export const deleteOwnAccount = (): Promise<boolean> => askAdminApi('deleteOwnAccount');

/** Everything the site keeps about the signed-in reader, to be saved as a file. */
export const exportOwnData = (): Promise<Record<string, unknown>> =>
  invokeAsUser('admin-api', { action: 'exportOwnData' });
