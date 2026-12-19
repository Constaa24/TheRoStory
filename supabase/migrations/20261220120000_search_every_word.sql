-- Search that reads the way people type.
--
-- search_articles matched the whole query as one phrase against titles,
-- content and the county. So "castle Transylvania" found nothing unless
-- those two words stood side by side, "Bucharest" found nothing at all
-- (the county is stored as București), and a place name, a caption or a
-- shelf could never be found. Now:
--   * each word is matched on its own and every word must be somewhere in
--     the story (up to six words are read);
--   * "somewhere" is the titles, the text, the county, the place names, the
--     era labels, the picture captions and the shelf's name, in either
--     language;
--   * București also answers to "Bucharest".
-- Unchanged: accent-insensitive, published stories only, the same columns
-- back, the same order (a title match first, then newest), SECURITY INVOKER,
-- the 3-character minimum for the query as a whole, and the grants.
--
-- The signature is the same, so CREATE OR REPLACE is enough.

create or replace function public.search_articles(p_query text, p_limit integer default 6)
returns table(
  id text, title_en text, title_ro text, type text, subtype text,
  media_url text, poster_url text, media_urls text[], location text,
  category_id text, user_id uuid, is_published boolean, created_at timestamptz,
  lat double precision, lng double precision, place_name_en text, place_name_ro text,
  year_start smallint, year_end smallint, era_label_en text, era_label_ro text, timeless boolean
)
language plpgsql
stable
set search_path to ''
as $function$
declare
  v_query    text;
  v_patterns text[];
  v_limit    integer := least(greatest(coalesce(p_limit, 6), 1), 50);
begin
  v_query := btrim(coalesce(p_query, ''));
  if length(v_query) < 3 then
    return;
  end if;

  -- One LIKE pattern per word, metacharacters escaped; at most six words.
  select coalesce(array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'), array[]::text[])
    into v_patterns
  from (
    select public.immutable_unaccent(x) as w
    from regexp_split_to_table(v_query, '\s+') with ordinality as t(x, n)
    where x <> ''
    order by n
    limit 6
  ) words;

  if coalesce(array_length(v_patterns, 1), 0) = 0 then
    return;
  end if;

  return query
  with hay as (
    select a.id as article_id,
           public.immutable_unaccent(concat_ws(' ', a.title_en, a.title_ro)) as titles,
           public.immutable_unaccent(concat_ws(' ',
             a.title_en, a.title_ro, a.content_en, a.content_ro, a.location,
             case when a.location = 'București' then 'Bucharest' end,
             a.place_name_en, a.place_name_ro, a.era_label_en, a.era_label_ro,
             c.name_en, c.name_ro,
             case when jsonb_typeof(a.media_captions) = 'array' then (
               select string_agg(concat_ws(' ', e ->> 'en', e ->> 'ro'), ' ')
               from jsonb_array_elements(a.media_captions) e
             ) end
           )) as everything
    from public.articles a
    left join public.categories c on c.id = a.category_id
    where a.is_published
  )
  select a.id, a.title_en, a.title_ro, a.type, a.subtype,
         a.media_url, a.poster_url, a.media_urls, a.location,
         a.category_id, a.user_id, a.is_published, a.created_at,
         a.lat, a.lng, a.place_name_en, a.place_name_ro,
         a.year_start, a.year_end, a.era_label_en, a.era_label_ro, a.timeless
  from hay h
  join public.articles a on a.id = h.article_id
  where h.everything ilike all (v_patterns)
  order by
    case when h.titles ilike all (v_patterns) then 0 else 1 end,
    a.created_at desc,
    a.id desc
  limit v_limit;
end;
$function$;

comment on function public.search_articles(text, integer) is
  'Accent-insensitive search over published stories: every word of the query must appear somewhere in the titles, text, county, place names, era labels, captions or shelf name. Returns the card columns with place and date. SECURITY INVOKER.';

revoke all on function public.search_articles(text, integer) from public;
grant execute on function public.search_articles(text, integer) to anon, authenticated, service_role;
