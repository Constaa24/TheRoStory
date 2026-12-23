/** Calling the site's Edge Functions as the signed-in person. */
import { supabase } from './client';

/** The HTTP status behind a function's error; none when it never answered. */
export const refusalStatus = (error: unknown): number | undefined =>
  (error as { context?: { status?: number } } | null)?.context?.status;

/**
 * Calls a function that checks who is asking. A session can go stale between
 * two pages, and the first call is then refused: it is renewed once and the
 * call repeated.
 */
export const invokeAsUser = async <T>(name: string, body: Record<string, unknown>): Promise<T> => {
  const call = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Not signed in');
    return supabase.functions.invoke(name, { body, headers: { Authorization: `Bearer ${session.access_token}` } });
  };
  let result = await call();
  if (refusalStatus(result.error) === 401) {
    const { error } = await supabase.auth.refreshSession();
    if (error) throw error;
    result = await call();
  }
  if (result.error) throw result.error;
  return result.data as T;
};

/** Asks admin-api to do something. False when it didn't, whatever the reason; the reason is in the console. */
export const askAdminApi = async (action: string, details: Record<string, unknown> = {}): Promise<boolean> => {
  try {
    return !!(await invokeAsUser<{ success?: boolean }>('admin-api', { action, ...details }))?.success;
  } catch (error) {
    console.error(`admin-api did not do ${action}:`, error);
    return false;
  }
};
