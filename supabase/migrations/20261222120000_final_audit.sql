-- Final audit, 22 December 2026: readers' notes, names, suspended accounts,
-- published stories, and what a new table is open to by default.
--
-- "API caller" below means a request that came through PostgREST, which
-- always sets a role claim. A session without one (the SQL editor, a
-- migration, the publishing job) keeps full control, as in the other guards.

-- ---------------------------------------------------------------- suspension
-- Suspending an account bans it in Auth, which stops new sessions but not an
-- access token already handed out: that one works until it expires, up to an
-- hour. The database now asks too.
create or replace function private.is_suspended()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select exists (
    select 1 from auth.users
    where id = auth.uid()
      and banned_until > now()
  );
$function$;

create or replace function private.is_admin()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid()
      and role = 'admin'
  ) and not private.is_suspended();
$function$;

create or replace function private.is_writer_or_admin()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid()
      and role in ('writer', 'admin')
  ) and not private.is_suspended();
$function$;

revoke all on function private.is_suspended() from public, anon;
grant execute on function private.is_suspended() to authenticated, service_role;

-- Restrictive: these narrow what the ordinary policies already allow.
create policy "Suspended accounts write no notes" on public.comments
  as restrictive for insert to authenticated
  with check (not (select private.is_suspended()));
create policy "Suspended accounts change no notes" on public.comments
  as restrictive for update to authenticated
  using (not (select private.is_suspended()));
create policy "Suspended accounts raise no flags" on public.comment_flags
  as restrictive for insert to authenticated
  with check (not (select private.is_suspended()));
create policy "Suspended accounts save no stories" on public.favorites
  as restrictive for insert to authenticated
  with check (not (select private.is_suspended()));
create policy "Suspended accounts keep their profile as it is" on public.profiles
  as restrictive for update to authenticated
  using (not (select private.is_suspended()));

-- -------------------------------------------------------------- readers' notes
-- Written by the site's own people: shown beside the name. Set below, never
-- taken from the request.
alter table public.comments add column by_staff boolean not null default false;
update public.comments c
   set by_staff = true
  from public.user_roles r
 where r.user_id = c.user_id and r.role = 'admin';

alter table public.comments
  add constraint comments_content_not_blank check (content ~ '\S'),
  add constraint comments_id_length check (char_length(id) <= 100);
alter table public.articles
  add constraint articles_id_length check (char_length(id) <= 100);

-- Runs before guard_comment_hidden and the display-name trigger (name order).
create or replace function private.check_new_comment()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  jwt_role text;
begin
  begin
    jwt_role := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
  exception when others then
    jwt_role := null;
  end;
  if jwt_role is null then
    jwt_role := nullif(current_setting('request.jwt.claim.role', true), '');
  end if;
  if jwt_role is null or jwt_role = 'service_role' then
    return new;
  end if;

  -- The time is the server's: the limit on notes per minute counts by it.
  new.created_at := now();
  new.by_staff := (select private.is_admin());

  -- A draft has no readers yet, and its id is not a secret worth keeping.
  if not new.by_staff and not exists (
    select 1 from public.articles where id = new.article_id and is_published
  ) then
    raise exception 'story_not_published' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function private.check_new_comment() from public, anon, authenticated;

create trigger check_new_comment
  before insert on public.comments
  for each row execute function private.check_new_comment();

-- Notes go off the site with their story, and come back with it.
drop policy "Visible comments are readable by anyone" on public.comments;
create policy "Visible comments are readable by anyone" on public.comments
  for select
  using (
    (
      hidden_at is null
      and exists (select 1 from public.articles a where a.id = article_id and a.is_published)
    )
    or user_id = (select auth.uid())
    or (select private.is_admin())
  );

-- ----------------------------------------------------------------------- names
-- "The RoStory", "RoStory Team", "R0-Story"...: a reader's note signed so
-- would read as the site speaking.
create or replace function private.is_site_name(p_name text)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select regexp_replace(translate(lower(coalesce(p_name, '')), '0', 'o'), '[^a-z]', '', 'g') like '%rostory%';
$function$;
revoke all on function private.is_site_name(text) from public, anon, authenticated;

create or replace function private.guard_display_name()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  new.display_name := btrim(new.display_name);
  if private.is_site_name(new.display_name)
     and not exists (select 1 from public.user_roles where user_id = new.id and role = 'admin') then
    raise exception 'reserved_name' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function private.guard_display_name() from public, anon, authenticated;

create trigger guard_display_name
  before update of display_name on public.profiles
  for each row
  when (new.display_name is distinct from old.display_name)
  execute function private.guard_display_name();

-- At sign-up the name is only tidied, never refused: a refusal here would
-- fail the sign-up itself with a database error. A name kept for the site
-- starts empty, and the reader picks another on their profile.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  chosen text := btrim(left(btrim(coalesce(
    nullif(btrim(new.raw_user_meta_data->>'display_name'), ''),
    new.raw_user_meta_data->>'full_name',
    ''
  )), 100));
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    case when private.is_site_name(chosen) then '' else chosen end,
    left(coalesce(new.raw_user_meta_data->>'avatar_url', ''), 2000)
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'reader')
  on conflict (user_id) do nothing;

  return new;
end;
$function$;

-- As before, plus: the name taken from the sign-up details when the profile
-- has none is checked too.
create or replace function public.set_comment_display_name()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  resolved_name text;
  jwt_role text;
begin
  begin
    jwt_role := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
  exception when others then
    jwt_role := null;
  end;
  if jwt_role is null then
    jwt_role := nullif(current_setting('request.jwt.claim.role', true), '');
  end if;

  -- service_role (data imports) may keep an explicitly supplied name.
  if jwt_role = 'service_role' then
    return new;
  end if;

  -- 1. The profile's name.
  select nullif(btrim(display_name), '') into resolved_name
  from public.profiles
  where id = new.user_id;

  -- 2. The name given at sign-up.
  if resolved_name is null then
    select coalesce(
      nullif(btrim(raw_user_meta_data->>'display_name'), ''),
      nullif(btrim(raw_user_meta_data->>'full_name'), '')
    ) into resolved_name
    from auth.users
    where id = new.user_id;
    if private.is_site_name(resolved_name) then
      resolved_name := null;
    end if;
  end if;

  -- 3. Otherwise 'Anonymous'. Never the email address, or any part of it.
  new.user_display_name := coalesce(resolved_name, 'Anonymous');
  return new;
end;
$function$;

-- ----------------------------------------------------------- published stories
-- Once an editor has published a story, its writer can no longer change or
-- delete it: only an admin can. The writer still sees it, and still has every
-- right over their drafts.
drop policy "Articles can be updated by writer or admin" on public.articles;
create policy "Articles can be updated by writer or admin" on public.articles
  for update to authenticated
  using (
    (user_id = (select auth.uid()) and not is_published and (select private.is_writer_or_admin()))
    or (select private.is_admin())
  )
  with check (
    (user_id = (select auth.uid()) and (select private.is_writer_or_admin()))
    or (select private.is_admin())
  );

drop policy "Articles can be deleted by owner or admin" on public.articles;
create policy "Articles can be deleted by owner or admin" on public.articles
  for delete to authenticated
  using (
    (user_id = (select auth.uid()) and not is_published and (select private.is_writer_or_admin()))
    or (select private.is_admin())
  );

-- The site never writes over a story's file (every upload gets a new name),
-- so only an admin may: otherwise a published picture could be swapped.
drop policy "Users can update own files in articles bucket" on storage.objects;
create policy "Admins can update files in articles bucket" on storage.objects
  for update to authenticated
  using (bucket_id = 'articles' and (select private.is_admin()))
  with check (bucket_id = 'articles' and (select private.is_admin()));

-- ------------------------------------------------------------ profile pictures
-- The site keeps one per reader and removes the one it replaces; twenty
-- leaves room for removals that failed, and no room for free file storage.
create or replace function private.avatar_count()
returns integer
language sql
stable security definer
set search_path to ''
as $function$
  select count(*)::integer
  from storage.objects
  where bucket_id = 'avatars'
    and name like auth.uid()::text || '/%';
$function$;
revoke all on function private.avatar_count() from public, anon;
grant execute on function private.avatar_count() to authenticated, service_role;

drop policy "Users can upload their own avatar" on storage.objects;
create policy "Users can upload their own avatar" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.avatar_count() < 20
    and not (select private.is_suspended())
  );

-- --------------------------------------------------------------- unused indexes
-- search_articles() matches every word against title, text and place joined
-- together, which none of these can serve. Five indexes over the full text of
-- every story were rewritten on each save and read by nothing.
drop index if exists public.articles_title_en_unaccent_trgm;
drop index if exists public.articles_title_ro_unaccent_trgm;
drop index if exists public.articles_content_en_unaccent_trgm;
drop index if exists public.articles_content_ro_unaccent_trgm;
drop index if exists public.articles_location_unaccent_trgm;

-- ----------------------------------------------------------- closed by default
-- A new table, sequence or function in `public` used to be open to every
-- visitor until someone remembered to close it. From here on a migration
-- grants what the site needs, by name; forgetting to is an error that shows
-- at once instead of a leak that doesn't. Nothing that exists changes.
-- (EXECUTE for PUBLIC is Postgres's own default, which only a rule without a
-- schema can take back.)
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
