import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Signs the reader out. The server is asked to end the session on every
 * device; without a connection, or when it answers with an error, supabase-js
 * keeps the reader signed in, and "Log out" seemed to do nothing. Then the
 * session is ended on this device alone, which needs no connection.
 */
export const endSession = async (auth: Pick<SupabaseClient["auth"], "signOut">): Promise<void> => {
  const failed = await auth.signOut().then(({ error }) => !!error, () => true);
  if (failed) await auth.signOut({ scope: "local" }).catch(() => {});
};
