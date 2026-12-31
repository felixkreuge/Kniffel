-- ⚓ Schiffe versenken, zweite Fassung: Extras (je einmal pro Partie) – Aufklärer, Bombe, Torpedo.
-- Nur Partien mit settings.specials haben sie, laufende Partien bleiben unverändert.
-- state.used[wer][art] = true, state.scans[wer] = [[Feld, Anzahl]…], state.last = letzter Zug { n, by, kind, cells, … } für die Animation
create or replace function public.ships_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update matches set state = jsonb_build_object('phase', 'place', 'ready', '{}'::jsonb, 'shots', '{}'::jsonb, 'sunk', '{}'::jsonb, 'left', 0),
    settings = jsonb_build_object('touch', coalesce((settings->>'touch')::boolean, false), 'again', coalesce((settings->>'again')::boolean, true),
      'salvo', coalesce((settings->>'salvo')::boolean, false), 'specials', coalesce((settings->>'specials')::boolean, false)),
    turn = null, deadline = case when mode = 'live' then now() + interval '3 minutes' end
  where id = p_id;
end $$;

-- Ein Feld beschießen, ohne den Zug zu beenden
create or replace function public.ships_hit(p_id uuid, p_user uuid, p_cell int, p_kind text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m matches; opp uuid; ships jsonb; s jsonb; mine jsonb; cells int[]; res text := 'miss'; sunk text;
begin
  select * into m from matches where id = p_id for update;
  select user_id into opp from match_players where match_id = p_id and user_id <> p_user;
  select data->'ships' into ships from match_private where match_id = p_id and user_id = opp;
  mine := coalesce(m.state->'shots'->(p_user::text), '[]'::jsonb);
  if exists (select 1 from jsonb_array_elements(mine) e where (e->>0)::int = p_cell) then raise exception 'Da hast du schon hingeschossen'; end if;
  for s in select * from jsonb_array_elements(ships) loop
    cells := ships_cells(s);
    if p_cell = any(cells) then
      res := 'hit';
      if (select count(*) from unnest(cells) z where z = p_cell or exists (select 1 from jsonb_array_elements(mine) e where (e->>0)::int = z and e->>1 <> 'miss')) = array_length(cells, 1) then
        res := 'sunk'; sunk := (s->>'len') || ':' || (s->>'x') || ':' || (s->>'y') || ':' || (s->>'dir');
      end if;
    end if;
  end loop;
  perform match_log(p_id, p_user, 'shot', jsonb_build_object('cell', p_cell, 'res', res, 'sunk', sunk) || case when p_kind = 'shot' then '{}'::jsonb else jsonb_build_object('via', p_kind) end);
  update matches set state = jsonb_set(state, array['shots', p_user::text], mine || jsonb_build_array(jsonb_build_array(p_cell, res)))
    || case when sunk is null then '{}'::jsonb else jsonb_build_object('sunk', (state->'sunk') || jsonb_build_object(opp::text, coalesce(state->'sunk'->(opp::text), '[]'::jsonb) || to_jsonb(sunk))) end,
    updated_at = now() where id = p_id;
  update match_players set public = public || jsonb_build_object('shots', coalesce((public->>'shots')::int, 0) + 1,
    'hits', coalesce((public->>'hits')::int, 0) + case when res = 'miss' then 0 else 1 end) where match_id = p_id and user_id = p_user;
  return jsonb_build_object('res', res, 'sunk', sunk);
end $$;

-- Zug abschließen: gewonnen? Sonst Salve/Nochmal/Wechsel
create or replace function public.ships_end(p_id uuid, p_user uuid, p_kind text, p_cells jsonb, p_hit boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; opp uuid;
begin
  select user_id into opp from match_players where match_id = p_id and user_id <> p_user;
  update matches set state = state || jsonb_build_object('progress', coalesce((state->>'progress')::int, 0) + 1,
    'last', jsonb_build_object('n', coalesce((state->'last'->>'n')::int, 0) + 1, 'by', p_user, 'kind', p_kind, 'cells', p_cells)) where id = p_id returning * into m;
  if coalesce(jsonb_array_length(m.state->'sunk'->(opp::text)), 0) = 5 then
    update matches set state = state || jsonb_build_object('phase', 'over', 'fleets', (select jsonb_object_agg(user_id::text, data->'ships') from match_private where match_id = p_id)) where id = p_id;
    perform match_finish(p_id, array[p_user]);
    return true;
  end if;
  if (m.settings->>'salvo')::boolean then
    if (m.state->>'left')::int > 1 then update matches set state = jsonb_set(state, '{left}', to_jsonb((state->>'left')::int - 1)) where id = p_id;
    else update matches set turn = opp where id = p_id; perform ships_refresh_left(p_id); end if;
  elsif not ((m.settings->>'again')::boolean and p_hit) then
    update matches set turn = opp where id = p_id;
  end if;
  update matches set deadline = case when mode = 'live' then now() + interval '60 seconds' end where id = p_id;
  return false;
end $$;

create or replace function public.ships_fire(p_id uuid, p_user uuid, p_cell int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; won boolean;
begin
  r := ships_hit(p_id, p_user, p_cell, 'shot');
  won := ships_end(p_id, p_user, 'shot', jsonb_build_array(p_cell), r->>'res' <> 'miss');
  return jsonb_build_object('result', r->>'res', 'sunk', r->'sunk') || case when won then '{"won": true}'::jsonb else '{}'::jsonb end;
end $$;

-- Welche Felder ein Extra abdeckt: radar = 3×3, bomb = Kreuz, torpedo = ganze Reihe von links
create or replace function public.ships_area(p_kind text, p_cell int) returns int[]
language sql immutable as $$
  select array_agg(c order by c) from generate_series(0, 99) c
  where case p_kind when 'radar' then abs(c / 10 - p_cell / 10) <= 1 and abs(c % 10 - p_cell % 10) <= 1
                    when 'bomb' then abs(c / 10 - p_cell / 10) + abs(c % 10 - p_cell % 10) <= 1
                    when 'torpedo' then c / 10 = p_cell / 10 else false end
$$;

create or replace function public.ships_special(p_id uuid, p_kind text, p_cell int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; opp uuid; area int[]; c int; r jsonb; n int := 0; done jsonb := '[]'; hit boolean := false; won boolean; best text := 'miss';
begin
  select * into m from matches where id = p_id and game = 'ships' for update;
  if not found or m.status <> 'playing' or m.state->>'phase' <> 'battle' then raise exception 'Gerade kein Schießen möglich'; end if;
  if m.turn is distinct from me then raise exception 'Du bist nicht dran'; end if;
  if not coalesce((m.settings->>'specials')::boolean, false) then raise exception 'Extras sind in dieser Partie aus'; end if;
  if p_kind is null or p_kind not in ('radar', 'bomb', 'torpedo') then raise exception 'Unbekanntes Extra'; end if;
  if p_cell is null or p_cell not between 0 and 99 then raise exception 'Ungültiges Feld'; end if;
  if coalesce((m.state->'used'->(me::text)->>p_kind)::boolean, false) then raise exception 'Das hast du schon benutzt'; end if;
  area := ships_area(p_kind, p_cell);
  -- schon beschossene Felder fallen weg
  select array_agg(a order by a) into area from unnest(area) a
    where not exists (select 1 from jsonb_array_elements(coalesce(m.state->'shots'->(me::text), '[]')) e where (e->>0)::int = a);
  if area is null then raise exception 'Da hast du schon alles beschossen'; end if;
  update matches set state = state || jsonb_build_object('used', coalesce(state->'used', '{}') || jsonb_build_object(me::text, coalesce(state->'used'->(me::text), '{}') || jsonb_build_object(p_kind, true))),
    updated_at = now() where id = p_id;
  if p_kind = 'radar' then
    -- zählt noch nicht getroffene Schiffsteile, danach darf man normal schießen
    select user_id into opp from match_players where match_id = p_id and user_id <> me;
    select count(*) into n from match_private p, jsonb_array_elements(p.data->'ships') s, unnest(ships_cells(s)) z where p.match_id = p_id and p.user_id = opp and z = any(area);
    perform match_log(p_id, me, 'radar', jsonb_build_object('cell', p_cell, 'n', n));
    update matches set state = state || jsonb_build_object('scans', coalesce(state->'scans', '{}') || jsonb_build_object(me::text, coalesce(state->'scans'->(me::text), '[]') || jsonb_build_array(jsonb_build_array(p_cell, n))),
      'last', jsonb_build_object('n', coalesce((state->'last'->>'n')::int, 0) + 1, 'by', me, 'kind', 'radar', 'cells', jsonb_build_array(p_cell), 'found', n)) where id = p_id;
    return jsonb_build_object('found', n);
  end if;
  foreach c in array area loop
    r := ships_hit(p_id, me, c, p_kind); done := done || to_jsonb(c);
    if r->>'res' <> 'miss' then hit := true; n := n + 1; end if;
    if r->>'res' = 'sunk' then best := 'sunk'; elsif r->>'res' = 'hit' and best = 'miss' then best := 'hit'; end if;
    exit when p_kind = 'torpedo' and hit; -- der Torpedo läuft von links bis zum ersten Schiff
  end loop;
  won := ships_end(p_id, me, p_kind, done, hit);
  return jsonb_build_object('result', best, 'cells', done, 'hits', n) || case when won then '{"won": true}'::jsonb else '{}'::jsonb end;
end $$;

-- 🤖 Der Bot wirft ab und zu Bombe oder Torpedo, wenn er gerade nichts verfolgt
create or replace function public.ships_bot_move(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; b uuid; opp uuid; c int; k text; chase boolean; n int; sunk_cells int;
begin
  select * into m from matches where id = p_id;
  if m.state->>'phase' = 'place' then
    select user_id into b from match_players where match_id = p_id and is_bot and not (m.state->'ready' ? user_id::text) limit 1;
    if b is null then return false; end if;
    perform match_as(b::text);
    perform ships_place(p_id, ships_random_fleet(coalesce((m.settings->>'touch')::boolean, false)));
    return true;
  elsif m.state->>'phase' = 'battle' and exists (select 1 from match_players where match_id = p_id and user_id = m.turn and is_bot) then
    b := m.turn;
    perform match_as(b::text);
    c := ships_bot_cell(p_id, b);
    if coalesce((m.settings->>'specials')::boolean, false) then
      select user_id into opp from match_players where match_id = p_id and user_id <> b;
      select count(*), count(*) filter (where e->>1 <> 'miss') into n, sunk_cells from jsonb_array_elements(coalesce(m.state->'shots'->(b::text), '[]')) e;
      chase := sunk_cells > (select coalesce(sum(split_part(s, ':', 1)::int), 0) from jsonb_array_elements_text(coalesce(m.state->'sunk'->(opp::text), '[]')) s);
      if not chase and n >= 5 and random() < 0.2 then
        k := (array['bomb', 'torpedo'])[1 + floor(random() * 2)::int];
        if not coalesce((m.state->'used'->(b::text)->>k)::boolean, false) then perform ships_special(p_id, k, c); return true; end if;
      end if;
    end if;
    perform ships_shoot(p_id, c);
    return true;
  end if;
  return false;
end $$;

do $$ declare f text; begin
  foreach f in array array['ships_init(uuid)','ships_hit(uuid,uuid,int,text)','ships_end(uuid,uuid,text,jsonb,boolean)','ships_fire(uuid,uuid,int)','ships_area(text,int)','ships_bot_move(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  revoke all on function public.ships_special(uuid,text,int) from public, anon;
  grant execute on function public.ships_special(uuid,text,int) to authenticated;
end $$;
