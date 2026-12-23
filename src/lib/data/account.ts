/** What a reader can do with their own account. */
import { askAdminApi, invokeAsUser } from './functions';

/** Deletes the account and everything it holds. */
export const deleteOwnAccount = (): Promise<boolean> => askAdminApi('deleteOwnAccount');

/** Everything the site keeps about the signed-in reader, to be saved as a file. */
export const exportOwnData = (): Promise<Record<string, unknown>> =>
  invokeAsUser('admin-api', { action: 'exportOwnData' });
