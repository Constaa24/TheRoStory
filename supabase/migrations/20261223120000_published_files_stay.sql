-- A published story's pictures and film stay as the editor published them.
--
-- Since 22 December only an admin may write over a file in the `articles`
-- bucket. A writer could still delete one of their own and upload another
-- under the same name, though, and the published story would show the new one
-- with nobody having approved it. Drafts are the writer's own, as before.

-- Compared by the file's own name, which the site makes unique (a timestamp
-- or a UUID), so an address written in a roundabout way ("…/./name.jpg")
-- still counts. One written with percent signs can't be compared at all: on
-- a story by the same person it is taken to be this file.
create or replace function private.is_published_media(p_name text)
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.articles a
    cross join lateral unnest(
      coalesce(a.media_urls, '{}') || array[a.media_url, a.poster_url, a.subtitles_en_url, a.subtitles_ro_url]
    ) as file(url)
    where a.is_published
      and (
        strpos(file.url, regexp_replace(p_name, '^.*/', '')) > 0
        or (a.user_id = auth.uid() and strpos(file.url, '%') > 0)
      )
  );
$function$;
revoke all on function private.is_published_media(text) from public, anon;
grant execute on function private.is_published_media(text) to authenticated, service_role;

drop policy "Users can delete own files in articles bucket" on storage.objects;
create policy "Writers can delete files of their drafts, admins any" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'articles'
    and (
      (select private.is_admin())
      or (
        (
          (storage.foldername(name))[1] = (select auth.uid())::text
          or ((storage.foldername(name))[1] in ('articles', 'carousels') and (storage.foldername(name))[2] = (select auth.uid())::text)
          or ((storage.foldername(name))[1] = 'stories' and (storage.foldername(name))[3] = (select auth.uid())::text)
        )
        and not (select private.is_suspended())
        and not private.is_published_media(name)
      )
    )
  );
