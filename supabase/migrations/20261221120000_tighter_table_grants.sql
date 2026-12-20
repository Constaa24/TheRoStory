-- Take back three table privileges nothing uses.
--
-- Row-level security already stops all three (profiles has no INSERT or
-- DELETE policy; a favorite carries nothing worth editing), so this changes
-- no behaviour. It is a second lock: if a policy is ever loosened by
-- mistake, the grant is still not there.
--   * profiles: INSERT and DELETE. A profile row is created by the
--     sign-up trigger (SECURITY DEFINER, runs as the table owner) and is
--     removed with the account by the admin API (service role). The site
--     only ever reads and UPDATEs the signed-in reader's own row.
--   * favorites: UPDATE. toggle_favorite does DELETE and INSERT .. ON
--     CONFLICT DO NOTHING; nothing rewrites a favorite.
-- Not touched: SELECT/INSERT/DELETE on favorites, UPDATE on profiles,
-- everything for service_role, and every other table.

revoke insert, delete on table public.profiles from authenticated;
revoke update on table public.favorites from authenticated;
