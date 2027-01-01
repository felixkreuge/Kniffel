-- Stadt, Land, Fluss: eigene Kategorien. Leere, doppelte und zu lange werden aufgeräumt (Spiegel: cleanCats in src/games/slf/rules.ts)
create or replace function public.slf_cats(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  with a as (select trim(left(trim(regexp_replace(e #>> '{}', '\s+', ' ', 'g')), 24)) c, o
      from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]' end) with ordinality x(e, o) where jsonb_typeof(e) = 'string'),
    b as (select distinct on (lower(c)) c, o from a where c <> '' order by lower(c), o),
    l as (select c, o from b order by o limit 8)
  select case when count(*) >= 3 then jsonb_agg(c order by o) else '["Stadt","Land","Fluss","Name","Tier","Beruf"]'::jsonb end from l $$;

create or replace function public.slf_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update matches set settings = jsonb_build_object('cats', slf_cats(settings->'cats'),
      'rounds', least(10, greatest(3, coalesce((settings->>'rounds')::int, 5))),
      'time', case when (settings->>'time')::int in (60, 90, 120) then (settings->>'time')::int else 90 end),
    state = jsonb_build_object('round', 0, 'used', '[]'::jsonb, 'totals', (select jsonb_object_agg(user_id::text, 0) from match_players where match_id = p_id),
      'history', '[]'::jsonb, 'progress', 0)
  where id = p_id;
  perform slf_new_round(p_id);
end $$;
revoke all on function public.slf_cats(jsonb) from public, anon, authenticated;
revoke all on function public.slf_init(uuid) from public, anon, authenticated;
