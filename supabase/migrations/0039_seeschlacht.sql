-- Schiffe versenken: „Seeschlacht“ für 3 bis 6 Leute (settings.multi) und Flotten am Ende immer aufdecken.
-- Alle laden gleichzeitig und geheim eine Salve (match_private.salvo), dann schlägt alles auf einmal ein.
-- state: fields {ziel: [[feld, res], …]} (für alle sichtbar), sunk, out {spieler: runde}, round, locked, miss, away, last {n, salvos, fresh, out}

update public.match_games set max_players = 6 where id = 'ships';

-- ── Fundament: Start ──
create or replace function public.ships_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare multi boolean;
begin
  select coalesce((m.settings->>'multi')::boolean, false) or (select count(*) from match_players where match_id = p_id) > 2 into multi from matches m where m.id = p_id;
  update matches set state = jsonb_build_object('phase', 'place', 'ready', '{}'::jsonb, 'shots', '{}'::jsonb, 'sunk', '{}'::jsonb, 'left', 0)
      || case when multi then '{"fields": {}, "out": {}, "locked": {}, "miss": {}, "away": {}, "used": {}}'::jsonb else '{}'::jsonb end,
    settings = jsonb_build_object('touch', coalesce((settings->>'touch')::boolean, false), 'again', not multi and coalesce((settings->>'again')::boolean, true),
      'salvo', not multi and coalesce((settings->>'salvo')::boolean, false), 'specials', coalesce((settings->>'specials')::boolean, false))
      || case when multi then '{"multi": true}'::jsonb else '{}'::jsonb end,
    turn = null, deadline = case when mode = 'live' then now() + interval '3 minutes' end
  where id = p_id;
end $$;

-- Alle Flotten stehen? Dann geht es los
create or replace function public.ships_begin(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id for update;
  if m.status <> 'playing' or m.state->>'phase' <> 'place'
    or exists (select 1 from match_players where match_id = p_id and not forfeited and not (m.state->'ready' ? user_id::text)) then return false; end if;
  if (m.settings->>'multi')::boolean then
    update matches set state = state || '{"phase": "battle", "round": 1}'::jsonb, deadline = case when mode = 'live' then clock_timestamp() + interval '60 seconds' end, updated_at = clock_timestamp() where id = p_id;
  else
    update matches set state = state || jsonb_build_object('phase', 'battle', 'left', 1), turn = (select user_id from match_players where match_id = p_id order by random() limit 1),
      deadline = case when mode = 'live' then now() + interval '60 seconds' end, updated_at = now() where id = p_id;
    perform ships_refresh_left(p_id);
  end if;
  return true;
end $$;

create or replace function public.ships_place(p_id uuid, p_ships jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches;
begin
  select * into m from matches where id = p_id and game = 'ships' for update;
  if not found or m.status <> 'playing' or m.state->>'phase' <> 'place' then raise exception 'Platzieren nicht möglich'; end if;
  if not exists (select 1 from match_players where match_id = p_id and user_id = me and not forfeited) then raise exception 'Nicht dein Spiel'; end if;
  perform ships_validate(p_ships, (m.settings->>'touch')::boolean);
  update match_private set data = jsonb_build_object('ships', p_ships) where match_id = p_id and user_id = me;
  perform match_log(p_id, me, 'place', jsonb_build_object('ships', p_ships));
  update matches set state = jsonb_set(state, '{ready}', (state->'ready') || jsonb_build_object(me::text, true)), updated_at = now() where id = p_id;
  perform ships_begin(p_id);
end $$;

-- ── Wohin schießen? (Bots und abgelaufene Zeit) ──
-- p_shots = Schüsse auf dieses Feld, p_plan = in dieser Salve schon verplant
create or replace function public.ships_pick(p_shots jsonb, p_sunk jsonb, p_plan int[], p_touch boolean) returns int
language plpgsql volatile set search_path = public as $$
declare shot int[]; sunkc int[] := '{}'; s text; open int[]; c int;
begin
  select coalesce(array_agg((e->>0)::int), '{}') || p_plan into shot from jsonb_array_elements(coalesce(p_shots, '[]')) e;
  for s in select jsonb_array_elements_text(coalesce(p_sunk, '[]')) loop
    sunkc := sunkc || ships_cells(jsonb_build_object('len', split_part(s, ':', 1)::int, 'x', split_part(s, ':', 2)::int, 'y', split_part(s, ':', 3)::int, 'dir', split_part(s, ':', 4)));
  end loop;
  select coalesce(array_agg((e->>0)::int), '{}') into open from jsonb_array_elements(coalesce(p_shots, '[]')) e where e->>1 <> 'miss' and not (e->>0)::int = any(sunkc);
  if array_length(open, 1) > 0 then
    select nb.n into c from (
      select o, n from unnest(open) o, lateral (select o - 10 n union all select o + 10 union all select o - 1 where o % 10 > 0 union all select o + 1 where o % 10 < 9) t) nb
      where nb.n between 0 and 99 and not nb.n = any(shot)
      order by (nb.o - (nb.n - nb.o)) = any(open) desc, random() limit 1;
    if c is not null then return c; end if;
  end if;
  select x into c from generate_series(0, 99) x
    where not x = any(shot)
      and (p_touch or not exists (select 1 from unnest(sunkc) z where abs(z / 10 - x / 10) <= 1 and abs(z % 10 - x % 10) <= 1))
    order by case when random() < 0.8 then (x / 10 + x % 10) % 2 else 0 end, random() limit 1;
  if c is null then select x into c from generate_series(0, 99) x where not x = any(shot) order by random() limit 1; end if;
  return c;
end $$;

create or replace function public.ships_bot_cell(p_id uuid, p_bot uuid) returns int
language plpgsql security definer set search_path = public as $$
declare m matches; opp uuid;
begin
  select * into m from matches where id = p_id;
  select user_id into opp from match_players where match_id = p_id and user_id <> p_bot;
  return ships_pick(m.state->'shots'->(p_bot::text), m.state->'sunk'->(opp::text), '{}', coalesce((m.settings->>'touch')::boolean, false));
end $$;

-- ── Seeschlacht ──
-- Schüsse pro Runde: 3, ab Runde 5 vier, ab Runde 9 fünf, als Geisterschiff 1 (Spiegel: salvoSize in src/games/ships/rules.ts)
create or replace function public.ships_salvo_size(p_state jsonb, p_user uuid) returns int
language sql immutable as $$ select case when p_state->'out' ? p_user::text then 1 when (p_state->>'round')::int >= 9 then 5 when (p_state->>'round')::int >= 5 then 4 else 3 end $$;

create or replace function public.ships_auto_salvo(p_id uuid, p_user uuid, p_extras boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m matches; res jsonb := '[]'; t text; c int; k text; plan jsonb := '{}'; pl int[]; i int; hunting boolean; extra boolean := false;
begin
  select * into m from matches where id = p_id;
  for i in 1..ships_salvo_size(m.state, p_user) loop
    -- gern da weitermachen, wo schon etwas brennt
    select x.u, x.hot into t, hunting from (
      select user_id::text u, (select count(*) from jsonb_array_elements(coalesce(m.state->'fields'->(user_id::text), '[]')) e where e->>1 <> 'miss')
        > (select coalesce(sum(split_part(s, ':', 1)::int), 0) from jsonb_array_elements_text(coalesce(m.state->'sunk'->(user_id::text), '[]')) s) hot
      from match_players where match_id = p_id and user_id <> p_user and not (m.state->'out' ? user_id::text)) x
      order by x.hot and random() < 0.6 desc, random() limit 1;
    exit when t is null;
    pl := array(select jsonb_array_elements_text(coalesce(plan->t, '[]'))::int);
    c := ships_pick(m.state->'fields'->t, m.state->'sunk'->t, pl, coalesce((m.settings->>'touch')::boolean, false));
    continue when c is null;
    k := 'shot';
    if p_extras and not extra and not hunting and (m.settings->>'specials')::boolean and not m.state->'out' ? p_user::text and random() < 0.12 then
      k := (array['bomb', 'torpedo'])[1 + floor(random() * 2)::int];
      if (m.state->'used'->(p_user::text)->>k)::boolean then k := 'shot'; else extra := true; end if;
    end if;
    plan := plan || jsonb_build_object(t, to_jsonb(pl || c));
    res := res || jsonb_build_object('to', t, 'kind', k, 'cell', c);
  end loop;
  return res;
end $$;

-- Auf wen wird noch gewartet? Geister nur live und nur, solange sie mitmachen
create or replace function public.ships_waiting(p_id uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.user_id), '{}') from match_players p join matches m on m.id = p.match_id
  where m.id = p_id and not p.forfeited and not (m.state->'locked' ? p.user_id::text) and not (m.state->'away' ? p.user_id::text)
    and (not (m.state->'out' ? p.user_id::text) or (m.mode = 'live' and not p.is_bot)) $$;

create or replace function public.ships_resolve(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; st jsonb; p record; r int; pass int; sh jsonb; u text; t text; k text; c int; i int; todo int[]; ok int[]; done jsonb; hits int;
  salvos jsonb := '[]'; fleets jsonb; fields jsonb; fresh jsonb := '{}'; shot jsonb := '{}'; parts jsonb := '{}'; outs jsonb := '[]';
  s jsonb; sc int[]; key text; names jsonb; alive uuid[]; winners uuid[]; was text;
begin
  select * into m from matches where id = p_id for update;
  if m.status <> 'playing' or m.state->>'phase' <> 'battle' then return; end if;
  st := m.state; r := (st->>'round')::int; fields := st->'fields';
  select jsonb_object_agg(user_id::text, data->'ships') into fleets from match_private where match_id = p_id;
  -- beschossene Felder und Schiffsteile vor dieser Runde, je Ziel
  for p in select user_id::text u from match_players where match_id = p_id loop
    shot := shot || jsonb_build_object(p.u, (select coalesce(jsonb_agg((e->>0)::int), '[]') from jsonb_array_elements(coalesce(fields->p.u, '[]')) e));
    parts := parts || jsonb_build_object(p.u, (select coalesce(jsonb_agg(z), '[]') from jsonb_array_elements(coalesce(nullif(fleets->p.u, 'null'), '[]')) q, unnest(ships_cells(q)) z));
  end loop;
  -- Salven einsammeln; wer die Zeit verpasst hat, schießt automatisch (Geister nicht)
  for p in select mp.user_id, mp.user_id::text u, pr.data->'salvo' salvo from match_players mp join match_private pr on pr.match_id = mp.match_id and pr.user_id = mp.user_id
    where mp.match_id = p_id and not mp.forfeited order by mp.seat loop
    if st->'locked' ? p.u then st := jsonb_set(st, array['miss', p.u], '0');
    else
      st := jsonb_set(st, array['miss', p.u], to_jsonb(coalesce((st->'miss'->>p.u)::int, 0) + 1));
      if st->'out' ? p.u or (st->'miss'->>p.u)::int >= 2 then st := jsonb_set(st, array['away', p.u], 'true'); end if;
      continue when st->'out' ? p.u;
      p.salvo := ships_auto_salvo(p_id, p.user_id, false);
    end if;
    for sh in select * from jsonb_array_elements(coalesce(p.salvo, '[]')) loop
      if not (st->'out' ? (sh->>'to')) then salvos := salvos || (sh || jsonb_build_object('by', p.u)); end if;
      if sh->>'kind' <> 'shot' then st := jsonb_set(st, array['used', p.u], coalesce(st->'used'->p.u, '{}') || jsonb_build_object(sh->>'kind', true)); end if;
    end loop;
  end loop;
  -- Alle Schüsse gelten gleichzeitig: gerechnet wird mit dem Stand vor der Runde. Torpedos zuletzt (Reihenfolge fürs Auge)
  done := '[]';
  for pass in 1..2 loop
    for sh in select * from jsonb_array_elements(salvos) loop
      k := sh->>'kind'; t := sh->>'to'; u := sh->>'by'; c := (sh->>'cell')::int;
      continue when (k = 'torpedo') <> (pass = 2);
      todo := array(select x from unnest(case when k = 'shot' then array[c] else ships_area(k, c) end) x where not (shot->t) @> to_jsonb(x) order by x);
      if k = 'radar' then -- nur für den, der ihn losgeschickt hat
        select count(*) into hits from unnest(todo) x where (parts->t) @> to_jsonb(x);
        update match_private set data = data || jsonb_build_object('scans', coalesce(data->'scans', '[]') || jsonb_build_array(jsonb_build_array(t, c, hits, r))) where match_id = p_id and user_id = u::uuid;
        perform match_log(p_id, u::uuid, 'radar', jsonb_build_object('cell', c, 'n', hits, 'to', t));
        continue;
      end if;
      ok := '{}'; hits := 0;
      foreach i in array todo loop
        ok := ok || i;
        was := case when (parts->t) @> to_jsonb(i) then 'hit' else 'miss' end;
        if was = 'hit' then hits := hits + 1; end if;
        if not exists (select 1 from jsonb_array_elements(coalesce(fresh->t, '[]')) e where (e->>0)::int = i) then
          fresh := jsonb_set(fresh, array[t], coalesce(fresh->t, '[]') || jsonb_build_array(jsonb_build_array(i, was)));
        end if;
        exit when k = 'torpedo' and was = 'hit';
      end loop;
      continue when ok = '{}';
      done := done || jsonb_build_object('by', u, 'to', t, 'kind', k, 'cells', to_jsonb(ok), 'hits', hits, 'sunk', '[]'::jsonb);
    end loop;
  end loop;
  salvos := done;
  -- Versenkt? Das letzte frische Feld des Schiffs trägt die Meldung, jeder Beteiligte bekommt es gutgeschrieben
  for t in select jsonb_object_keys(fresh) loop
    fields := jsonb_set(fields, array[t], coalesce(fields->t, '[]') || (fresh->t));
    for s in select * from jsonb_array_elements(fleets->t) loop
      sc := ships_cells(s); key := (s->>'len') || ':' || (s->>'x') || ':' || (s->>'y') || ':' || (s->>'dir');
      continue when coalesce(st->'sunk'->t, '[]') ? key
        or (select count(*) from jsonb_array_elements(fields->t) e where (e->>0)::int = any(sc)) < array_length(sc, 1);
      st := jsonb_set(st, array['sunk', t], coalesce(st->'sunk'->t, '[]') || to_jsonb(key));
      select max(o) - 1 into i from jsonb_array_elements(fields->t) with ordinality x(e, o) where (e->>0)::int = any(sc);
      fields := jsonb_set(fields, array[t, i::text, '1'], '"sunk"');
      select jsonb_agg(case when v->>'to' = t and exists (select 1 from jsonb_array_elements_text(v->'cells') z where z::int = any(sc))
        then jsonb_set(v, '{sunk}', (v->'sunk') || (s->'len')) else v end order by o) into salvos from jsonb_array_elements(salvos) with ordinality y(v, o);
    end loop;
    if jsonb_array_length(coalesce(st->'sunk'->t, '[]')) = 5 then st := jsonb_set(st, array['out', t], to_jsonb(r)); outs := outs || to_jsonb(t); end if;
  end loop;
  -- Protokoll und Trefferzahlen
  for sh in select * from jsonb_array_elements(salvos) loop
    perform match_log(p_id, (sh->>'by')::uuid, 'shot', jsonb_build_object('cell', z::int, 'to', sh->>'to', 'res', case when not (parts->(sh->>'to')) @> to_jsonb(z::int) then 'miss'
        when (select e->>1 from jsonb_array_elements(fields->(sh->>'to')) e where (e->>0)::int = z::int) = 'sunk' then 'sunk' else 'hit' end)
      || case when sh->>'kind' = 'shot' then '{}'::jsonb else jsonb_build_object('via', sh->>'kind') end) from jsonb_array_elements_text(sh->'cells') z;
    update match_players set score = score + (sh->>'hits')::int, public = public || jsonb_build_object('shots', coalesce((public->>'shots')::int, 0) + jsonb_array_length(sh->'cells'),
      'hits', coalesce((public->>'hits')::int, 0) + (sh->>'hits')::int, 'sunk', coalesce((public->>'sunk')::int, 0) + jsonb_array_length(sh->'sunk')) where match_id = p_id and user_id = (sh->>'by')::uuid;
  end loop;
  update match_private set data = data - 'salvo' where match_id = p_id and data ? 'salvo';
  st := st || jsonb_build_object('fields', fields, 'round', r + 1, 'locked', '{}'::jsonb, 'progress', coalesce((st->>'progress')::int, 0) + 3,
    'last', jsonb_build_object('n', r, 'salvos', salvos, 'out', outs, 'fresh', (select coalesce(jsonb_object_agg(f.key, jsonb_array_length(f.value)), '{}') from jsonb_each(fresh) f)));
  -- Zeit fürs Zuschauen kommt obendrauf
  update matches set state = st, updated_at = clock_timestamp(),
    deadline = case when mode = 'live' then clock_timestamp() + make_interval(secs => 45 + 3 * (select count(*) from jsonb_object_keys(fresh))) end where id = p_id;
  select array_agg(user_id) into alive from match_players where match_id = p_id and not forfeited and not (st->'out' ? user_id::text);
  if coalesce(array_length(alive, 1), 0) <= 1 then
    -- Gehen die letzten gleichzeitig unter, teilen sie sich den Sieg
    winners := coalesce(alive, array(select user_id from match_players where match_id = p_id and not forfeited and outs ? user_id::text));
    perform match_finish(p_id, winners);
  end if;
end $$;

-- p_shots = [{to, kind: shot|bomb|torpedo|radar, cell}], ein Extra ersetzt einen Schuss
create or replace function public.ships_salvo(p_id uuid, p_round int, p_shots jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; s jsonb; k text; t text; c int; clean jsonb := '[]'; ghost boolean;
begin
  select * into m from matches where id = p_id and game = 'ships' for update;
  if not found or not exists (select 1 from match_players where match_id = p_id and user_id = me and not forfeited) then raise exception 'Nicht dein Spiel'; end if;
  if m.status <> 'playing' or m.state->>'phase' <> 'battle' or not coalesce((m.settings->>'multi')::boolean, false) then raise exception 'Gerade kein Schießen möglich'; end if;
  if p_round is distinct from (m.state->>'round')::int then raise exception 'Die Runde ist schon vorbei'; end if;
  if m.state->'locked' ? me::text then raise exception 'Deine Salve ist schon geladen'; end if;
  ghost := m.state->'out' ? me::text;
  if p_shots is null or jsonb_typeof(p_shots) <> 'array' or jsonb_array_length(p_shots) not between 1 and ships_salvo_size(m.state, me) then raise exception 'Ungültige Salve'; end if;
  for s in select * from jsonb_array_elements(p_shots) loop
    k := s->>'kind'; t := s->>'to'; c := (s->>'cell')::int;
    if t is null or t = me::text or m.state->'out' ? t or not exists (select 1 from match_players where match_id = p_id and user_id::text = t) then raise exception 'Ungültiges Ziel'; end if;
    if c is null or c not between 0 and 99 then raise exception 'Ungültiges Feld'; end if;
    if k is null or k not in ('shot', 'bomb', 'torpedo', 'radar') then raise exception 'Unbekanntes Extra'; end if;
    if k <> 'shot' then
      if ghost then raise exception 'Geisterschiffe haben keine Extras'; end if;
      if not (m.settings->>'specials')::boolean then raise exception 'Extras sind in dieser Partie aus'; end if;
      if (m.state->'used'->(me::text)->>k)::boolean or exists (select 1 from jsonb_array_elements(clean) e where e->>'kind' = k) then raise exception 'Das hast du schon benutzt'; end if;
    elsif exists (select 1 from jsonb_array_elements(clean) e where e->>'kind' = 'shot' and e->>'to' = t and (e->>'cell')::int = c) then raise exception 'Zweimal dasselbe Feld'; end if;
    if not exists (select 1 from unnest(case when k = 'shot' then array[c] else ships_area(k, c) end) x
      where not exists (select 1 from jsonb_array_elements(coalesce(m.state->'fields'->t, '[]')) e where (e->>0)::int = x)) then raise exception 'Da wurde schon hingeschossen'; end if;
    clean := clean || jsonb_build_object('to', t, 'kind', k, 'cell', c);
  end loop;
  update match_private set data = data || jsonb_build_object('salvo', clean) where match_id = p_id and user_id = me;
  update matches set state = jsonb_set(state, '{locked}', (state->'locked') || jsonb_build_object(me::text, true)) || jsonb_build_object('away', (state->'away') - me::text),
    updated_at = clock_timestamp() where id = p_id;
  if ships_waiting(p_id) = '{}' then perform ships_resolve(p_id); end if;
end $$;

create or replace function public.ships_timeout(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; p record; c int;
begin
  select * into m from matches where id = p_id for update;
  -- mehrere Handys melden dieselbe Frist: nur das erste zählt
  if m.status <> 'playing' or m.deadline > clock_timestamp() then return; end if;
  if m.state->>'phase' = 'place' then
    for p in select * from match_players where match_id = p_id and not forfeited and not (m.state->'ready' ? user_id::text) loop
      update match_private set data = jsonb_build_object('ships', ships_random_fleet((m.settings->>'touch')::boolean)) where match_id = p_id and user_id = p.user_id;
      update matches set state = jsonb_set(state, '{ready}', (state->'ready') || jsonb_build_object(p.user_id::text, true)) where id = p_id;
    end loop;
    perform ships_begin(p_id);
  elsif m.state->>'phase' = 'battle' and (m.settings->>'multi')::boolean then perform ships_resolve(p_id);
  elsif m.state->>'phase' = 'battle' then
    select x into c from generate_series(0, 99) x
      where not exists (select 1 from jsonb_array_elements(coalesce(m.state->'shots'->(m.turn::text), '[]')) e where (e->>0)::int = x)
      order by random() limit 1;
    perform ships_fire(p_id, m.turn, c);
  end if;
end $$;

create or replace function public.ships_on_leave(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; alive uuid[];
begin
  select * into m from matches where id = p_id for update;
  if not coalesce((m.settings->>'multi')::boolean, false) then return; end if;
  if m.state->'out' ? p_user::text then
    -- schon versenkt: kein Aufgeben, guckt nur nicht mehr zu
    update match_players set forfeited = false where match_id = p_id and user_id = p_user;
    update matches set state = jsonb_set(state, array['away', p_user::text], 'true'), updated_at = clock_timestamp() where id = p_id;
  else
    update matches set state = jsonb_set(state, array['out', p_user::text], coalesce(state->'round', '0')), updated_at = clock_timestamp() where id = p_id returning * into m;
    select array_agg(user_id) into alive from match_players where match_id = p_id and not forfeited and not (m.state->'out' ? user_id::text);
    if coalesce(array_length(alive, 1), 0) <= 1 then perform match_finish(p_id, alive, coalesce((m.state->>'progress')::int, 0) >= 10); return; end if;
  end if;
  if m.state->>'phase' = 'place' then perform ships_begin(p_id);
  elsif ships_waiting(p_id) = '{}' and (select state->'locked' <> '{}' from matches where id = p_id) then perform ships_resolve(p_id); end if;
end $$;

create or replace function public.ships_bot_move(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; b uuid; opp uuid; c int; k text; chase boolean; n int; sunk_cells int; acted boolean := false;
begin
  select * into m from matches where id = p_id;
  if m.state->>'phase' = 'place' then
    for b in select user_id from match_players where match_id = p_id and is_bot and not forfeited and not (m.state->'ready' ? user_id::text) order by seat loop
      perform match_as(b::text);
      perform ships_place(p_id, ships_random_fleet(coalesce((m.settings->>'touch')::boolean, false)));
      acted := true;
    end loop;
    return acted;
  elsif m.state->>'phase' = 'battle' and (m.settings->>'multi')::boolean then
    for b in select user_id from match_players where match_id = p_id and is_bot and not forfeited and not (m.state->'out' ? user_id::text) and not (m.state->'locked' ? user_id::text) order by seat loop
      perform match_as(b::text);
      perform ships_salvo(p_id, (m.state->>'round')::int, ships_auto_salvo(p_id, b, true));
      acted := true;
    end loop;
    return acted;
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

-- ── Am Ende alle Flotten aufdecken, egal wie die Partie ausgeht (auch beim Aufgeben) ──
create or replace function public.ships_reveal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.state := new.state || jsonb_build_object('phase', 'over', 'fleets', (select coalesce(jsonb_object_agg(user_id::text, data->'ships'), '{}') from match_private where match_id = new.id and data ? 'ships'));
  return new;
end $$;
drop trigger if exists ships_reveal on public.matches;
create trigger ships_reveal before update on public.matches for each row
  when (new.game = 'ships' and old.status = 'playing' and new.status = 'finished' and new.state->>'phase' = 'battle') execute function public.ships_reveal();

-- ── Statistik und Push kennen die Seeschlacht ──
create or replace function public.ships_stats(p_me uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select m.id, p_me = any(m.winners) and not coalesce((m.settings->>'multi')::boolean, false) won from matches m join match_players p on p.match_id = m.id and p.user_id = p_me
                where m.game = 'ships' and m.status = 'finished' and not p.forfeited),
  shots as (select mv.match_id, mv.data from match_moves mv join mine on mine.id = mv.match_id where mv.user_id = p_me and mv.type = 'shot'),
  opp as (select mv.data from match_moves mv join mine on mine.id = mv.match_id where mv.user_id <> p_me and mv.type = 'shot' and coalesce(mv.data->>'to', p_me::text) = p_me::text),
  per as (select match_id, count(*) n from shots group by match_id)
  select jsonb_build_object(
    'kpis', jsonb_build_array(
      jsonb_build_object('label', 'Trefferquote', 'value', coalesce(round(100.0 * (select count(*) from shots where data->>'res' <> 'miss') / nullif((select count(*) from shots), 0)), 0) || ' %',
        'sub', (select count(*) from shots) || ' Schüsse'),
      jsonb_build_object('label', 'Versenkt', 'value', (select count(*) from shots where data->>'res' = 'sunk')::text, 'sub', 'Schiffe auf den Grund geschickt'),
      jsonb_build_object('label', 'Ø Schüsse pro Partie', 'value', coalesce(round((select avg(n) from per)), 0)::text, 'sub', 'eigene Schüsse'),
      jsonb_build_object('label', 'Verloren gegangen', 'value', (select count(*) from opp where data->>'res' = 'sunk')::text, 'sub', 'eigene Schiffe versenkt')),
    'luck', jsonb_build_object('title', 'Trefferglück', 'note', 'Zufällig geschossen trifft man 17 % der Felder',
      'bars', jsonb_build_array(
        jsonb_build_object('label', 'Du', 'actual', coalesce(round((select count(*) from shots where data->>'res' <> 'miss')::numeric / nullif((select count(*) from shots), 0), 3), 0), 'expected', 0.17),
        jsonb_build_object('label', 'Gegner', 'actual', coalesce(round((select count(*) from opp where data->>'res' <> 'miss')::numeric / nullif((select count(*) from opp), 0), 3), 0), 'expected', 0.17))),
    'records', jsonb_build_array(
      jsonb_build_object('label', 'Schnellster Sieg', 'value', coalesce((select min(n) || ' Schüsse' from per join mine on mine.id = per.match_id where mine.won), '–'))))
$$;

create or replace function public.push_match(p_match uuid, u uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; others text; res text; t boolean;
begin
  select * into m from matches where id = p_match;
  if not found or match_solo(p_match) then return; end if;
  select string_agg(p.display_name, ', ' order by mp.seat) into others from match_players mp join profiles p on p.id = mp.user_id where mp.match_id = p_match and mp.user_id <> u;
  t := m.status = 'playing' and (coalesce(m.turn = u, false) or (m.game = 'ships' and m.state->>'phase' = 'battle' and m.state ? 'round' and not m.state->'locked' ? u::text));
  res := case when u = any(m.winners) then 'Du hast gewonnen! 🏆' when coalesce(cardinality(m.winners), 0) = 0 then 'Kein Sieger'
    else (select string_agg(display_name, ', ') from profiles where id = any(m.winners)) || ' gewinnt' end;
  perform push_say(u, p_kind, case m.game when 'ships' then case when (m.settings->>'multi')::boolean then 'Seeschlacht' else 'Schiffe versenken' end when 'schocken' then 'Schocken' when 'maumau' then 'Mau-Mau'
    when 'slf' then 'Stadt Land Fluss' when 'poker' then 'Poker' else m.game end, coalesce(others, '?'), t, res, 'match-' || p_match, '/match/' || p_match);
end $$;

create or replace function public.push_on_match() returns trigger
language plpgsql security definer set search_path = public as $$
declare m matches; p record;
begin
  select * into m from matches where id = new.id;
  if not found or match_solo(new.id) then return null; end if;
  delete from push_queue where tag = 'match-' || new.id and sent_at is null and created_at < now()
    and (m.status <> 'playing' or (m.turn is not null and user_id <> m.turn));
  for p in select * from match_players where match_id = new.id and not forfeited and not is_bot loop
    if old.status = 'waiting' and new.status = 'playing' then perform push_match(new.id, p.user_id, 'start');
    elsif new.status = 'finished' and old.status = 'playing' then perform push_match(new.id, p.user_id, 'end');
    elsif m.status = 'playing' and m.turn = p.user_id and old.turn is distinct from new.turn
      and not coalesce((m.state #>> array['p', p.user_id::text, 'away'])::boolean, false) then perform push_match(new.id, p.user_id, 'turn');
    elsif m.status = 'playing' and m.game = 'ships' and m.mode = 'async' and old.state->'round' is distinct from new.state->'round'
      and not m.state->'out' ? p.user_id::text and not m.state->'locked' ? p.user_id::text then perform push_match(new.id, p.user_id, 'turn'); -- neue Runde Seeschlacht
    end if;
  end loop;
  return null;
exception when others then raise warning 'Push: %', sqlerrm; return null;
end $$;

-- Bots: wie gehabt, aber nicht durchrasen, wenn nur noch zugeschaut wird
create or replace function public.match_bot_step(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare m matches; acted boolean; caller text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  select * into m from matches where id = p_id for update;
  if not found or m.status <> 'playing' or not exists (select 1 from match_players where match_id = p_id and is_bot and not forfeited) then return 'idle'; end if;
  if auth.uid() is not null and not exists (select 1 from match_players where match_id = p_id and user_id = auth.uid()) then
    raise exception 'Nicht dein Spiel';
  end if;
  -- Bots nicht hetzen. Schocken: erst soll jeder den letzten Wurf gesehen haben (src/pages/match/paced.ts)
  if m.updated_at > clock_timestamp() - make_interval(secs => case when m.game = 'ships' and m.state->'away' <> '{}' then 6 -- nur noch Zuschauer: Runden in Ruhe ansehen
      when m.game <> 'schocken' then 0.65
      when coalesce((m.state->'round'->>'rollNo')::int, 0) > 0 then 1.5 else 2.6 end) then return 'wait'; end if;
  begin
    execute format('select %I($1)', m.game || '_bot_move') into acted using p_id;
  exception when others then
    -- Bot hat sich verrannt: wie bei abgelaufener Zeit automatisch ziehen
    perform set_config('request.jwt.claim.sub', caller, true);
    raise warning 'Bot-Zug % fehlgeschlagen: %', m.game, sqlerrm;
    execute format('select %I($1)', m.game || '_timeout') using p_id;
    acted := true;
  end;
  perform set_config('request.jwt.claim.sub', caller, true);
  return case when acted then 'acted' else 'idle' end;
end $$;

drop trigger if exists push_match on public.matches;
create constraint trigger push_match after update on public.matches deferrable initially deferred
  for each row when (old.status is distinct from new.status or old.turn is distinct from new.turn or (new.game = 'ships' and old.state->'round' is distinct from new.state->'round'))
  execute function public.push_on_match();

do $$ declare f text; begin
  foreach f in array array['ships_begin(uuid)', 'ships_pick(jsonb,jsonb,int[],boolean)', 'ships_bot_cell(uuid,uuid)', 'ships_auto_salvo(uuid,uuid,boolean)', 'ships_waiting(uuid)', 'ships_resolve(uuid)',
    'ships_timeout(uuid)', 'ships_on_leave(uuid,uuid)', 'ships_bot_move(uuid)', 'ships_init(uuid)', 'ships_salvo_size(jsonb,uuid)', 'ships_reveal()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  revoke all on function public.ships_salvo(uuid,int,jsonb) from public, anon;
  grant execute on function public.ships_salvo(uuid,int,jsonb) to authenticated;
end $$;
