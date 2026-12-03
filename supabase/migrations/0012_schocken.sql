-- 🍺 Schocken: 13 Deckel, bis zu 3 Würfe, zwei Halbzeiten + Finale (oder Kurzvariante)

-- Wertung: höherer score gewinnt
create or replace function public.schocken_hand(p_d int[]) returns jsonb
language plpgsql immutable as $$
declare a int; b int; c int; s int[];
begin
  select array_agg(x order by x desc) into s from unnest(p_d) x;
  a := s[1]; b := s[2]; c := s[3];
  if a = 1 and b = 1 and c = 1 then return jsonb_build_object('score', 10000, 'deckel', 13, 'name', 'Schock aus'); end if;
  if a = 4 and b = 2 and c = 1 then return jsonb_build_object('score', 9000, 'deckel', 7, 'name', 'Jule'); end if;
  if b = 1 and c = 1 then
    if a = 2 then return jsonb_build_object('score', 8002, 'deckel', 2, 'name', 'Schock doof'); end if;
    return jsonb_build_object('score', 8000 + a, 'deckel', a, 'name', 'Schock ' || a);
  end if;
  if a = b and b = c then return jsonb_build_object('score', 7000 + a, 'deckel', 3, 'name', 'General'); end if;
  if a = b + 1 and b = c + 1 then return jsonb_build_object('score', 6000 + a, 'deckel', 2, 'name', 'Straße'); end if;
  return jsonb_build_object('score', a * 100 + b * 10 + c, 'deckel', 1, 'name', a || '-' || b || '-' || c);
end $$;

-- Neue Runde: Reihenfolge ab Starter über alle aktiven Spieler (Sitzreihenfolge)
create or replace function public.schocken_new_round(p_id uuid, p_starter uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; ord jsonb; act jsonb;
begin
  select * into m from matches where id = p_id for update;
  act := m.state->'active';
  select jsonb_agg(u order by (case when s >= st then s else s + 100 end)) into ord
  from (select p.user_id::text u, p.seat s, (select seat from match_players where match_id = p_id and user_id = p_starter) st
        from match_players p where p.match_id = p_id and act ? p.user_id::text) x;
  update matches set state = state || jsonb_build_object('round', jsonb_build_object(
      'order', ord, 'idx', 0, 'maxRolls', null, 'dice', '[0,0,0]'::jsonb, 'held', '[false,false,false]'::jsonb, 'rollNo', 0, 'mustRoll', false, 'results', '{}'::jsonb)),
    turn = (ord->>0)::uuid,
    deadline = case when mode = 'live' then now() + interval '45 seconds' end, updated_at = now()
  where id = p_id;
end $$;

create or replace function public.schocken_new_half(p_id uuid, p_players uuid[], p_starter uuid, p_half int) returns void
language plpgsql security definer set search_path = public as $$
begin
  update matches set state = state || jsonb_build_object('half', p_half, 'pot', 13,
      'deckel', (select jsonb_object_agg(x::text, 0) from unnest(p_players) x),
      'active', (select jsonb_agg(x::text) from unnest(p_players) x))
  where id = p_id;
  perform schocken_new_round(p_id, p_starter);
end $$;

create or replace function public.schocken_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ps uuid[]; st uuid;
begin
  update matches set settings = jsonb_build_object('halves', case when (settings->>'halves')::int = 1 then 1 else 2 end,
      'flip6', coalesce((settings->>'flip6')::boolean, true)),
    state = jsonb_build_object('halfLosers', '[]'::jsonb, 'log', '[]'::jsonb, 'progress', 0)
  where id = p_id;
  select array_agg(user_id order by seat) into ps from match_players where match_id = p_id;
  select user_id into st from match_players where match_id = p_id order by random() limit 1;
  perform schocken_new_half(p_id, ps, st, 1);
end $$;

-- Runde auswerten, Deckel verschieben, ggf. Halbzeit/Spiel beenden
create or replace function public.schocken_settle(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; r jsonb; ord jsonb; i int; u text; res jsonb; best text; worst text; bs int; ws int; amount int; v_pot int; dk jsonb; give int;
  active jsonb; half_loser text; losers jsonb; players uuid[]; loser uuid; winners uuid[];
begin
  select * into m from matches where id = p_id for update;
  r := m.state->'round'; ord := r->'order';
  -- bester / schlechtester Wurf (Gleichstand: weniger Würfe gewinnt, dann wer früher dran war)
  for i in 0..jsonb_array_length(ord) - 1 loop
    u := ord->>i; res := r->'results'->u;
    if best is null or (res->>'score')::int > bs
       or ((res->>'score')::int = bs and (res->>'rolls')::int < (r->'results'->best->>'rolls')::int) then
      best := u; bs := (res->>'score')::int;
    end if;
    if worst is null or (res->>'score')::int < ws
       or ((res->>'score')::int = ws and (res->>'rolls')::int >= (r->'results'->worst->>'rolls')::int) then
      worst := u; ws := (res->>'score')::int;
    end if;
  end loop;
  amount := (r->'results'->best->>'deckel')::int;
  v_pot := (m.state->>'pot')::int; dk := m.state->'deckel'; active := m.state->'active';
  if amount = 13 then -- Schock aus: Verlierer bekommt alles
    select jsonb_object_agg(k, case when k = worst then 13 else 0 end) into dk from jsonb_object_keys(dk) k;
    v_pot := 0; give := 13;
  elsif v_pot > 0 then
    give := least(amount, v_pot); v_pot := v_pot - give;
    dk := jsonb_set(dk, array[worst], to_jsonb((dk->>worst)::int + give));
  else
    give := least(amount, (dk->>best)::int);
    dk := jsonb_set(dk, array[best], to_jsonb((dk->>best)::int - give));
    dk := jsonb_set(dk, array[worst], to_jsonb((dk->>worst)::int + give));
  end if;
  update match_players set public = public || jsonb_build_object('lost', coalesce((public->>'lost')::int, 0) + 1)
    where match_id = p_id and user_id = worst::uuid;
  update match_players set public = public || jsonb_build_object(
      'schockaus', coalesce((public->>'schockaus')::int, 0) + case when (r->'results'->best->>'name') = 'Schock aus' then 1 else 0 end,
      'jule', coalesce((public->>'jule')::int, 0) + case when (r->'results'->best->>'name') = 'Jule' then 1 else 0 end)
    where match_id = p_id and user_id = best::uuid;
  -- Ohne Deckel in der Mitte: wer keine Deckel hat, ist raus (sicher)
  if v_pot = 0 then
    select coalesce(jsonb_agg(a), '[]'::jsonb) into active from jsonb_array_elements_text(active) a where (dk->>a)::int > 0;
  end if;
  update matches set state = state || jsonb_build_object('pot', v_pot, 'deckel', dk, 'active', active, 'progress', coalesce((state->>'progress')::int, 0) + 1,
      'last', jsonb_build_object('winner', best, 'loser', worst, 'amount', give, 'hand', r->'results'->best->'name', 'results', r->'results'))
  where id = p_id returning * into m;
  update match_players p set score = coalesce((dk->>p.user_id::text)::int, 0) where match_id = p_id;

  -- Halbzeit verloren?
  if v_pot = 0 and jsonb_array_length(active) <= 1 then
    half_loser := coalesce(active->>0, worst);
    losers := (m.state->'halfLosers') || to_jsonb(half_loser);
    update matches set state = jsonb_set(state, '{halfLosers}', losers) where id = p_id;
    update match_players set public = public || jsonb_build_object('halves', coalesce((public->>'halves')::int, 0) + 1)
      where match_id = p_id and user_id = half_loser::uuid;
    select array_agg(user_id order by seat) into players from match_players where match_id = p_id and not forfeited;
    loser := null;
    if (m.settings->>'halves')::int = 1 or (m.state->>'half')::int = 3 then
      loser := half_loser::uuid;
    elsif (m.state->>'half')::int = 1 then
      perform schocken_new_half(p_id, players, half_loser::uuid, 2); return;
    elsif losers->>0 = losers->>1 then
      loser := half_loser::uuid;
    else -- Finale der beiden Halbzeit-Verlierer
      perform schocken_new_half(p_id, array[(losers->>0)::uuid, (losers->>1)::uuid], half_loser::uuid, 3); return;
    end if;
    select array_agg(user_id) into winners from match_players where match_id = p_id and not forfeited and user_id <> loser;
    update matches set state = state || jsonb_build_object('phase', 'over', 'loser', loser) where id = p_id;
    perform match_finish(p_id, winners);
    return;
  end if;
  perform schocken_new_round(p_id, case when active ? worst then worst::uuid else (active->>0)::uuid end);
end $$;

-- Zug beenden
create or replace function public.schocken_finish_turn(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; r jsonb; u text; h jsonb; nidx int;
begin
  select * into m from matches where id = p_id for update;
  r := m.state->'round'; u := r->'order'->>((r->>'idx')::int);
  h := schocken_hand(array[(r->'dice'->>0)::int, (r->'dice'->>1)::int, (r->'dice'->>2)::int]);
  r := jsonb_set(r, array['results', u], h || jsonb_build_object('dice', r->'dice', 'rolls', r->'rollNo'));
  perform match_log(p_id, u::uuid, 'stand', h || jsonb_build_object('dice', r->'dice', 'rolls', r->'rollNo'));
  if (r->>'idx')::int = 0 then r := jsonb_set(r, '{maxRolls}', r->'rollNo'); end if;
  nidx := (r->>'idx')::int + 1;
  if nidx >= jsonb_array_length(r->'order') then
    update matches set state = jsonb_set(state, '{round}', r) where id = p_id;
    perform schocken_settle(p_id);
    perform match_log(p_id, null, 'round', (select (state->'last') - 'results'::text from matches where id = p_id));
    return;
  end if;
  r := r || jsonb_build_object('idx', nidx, 'dice', '[0,0,0]'::jsonb, 'held', '[false,false,false]'::jsonb, 'rollNo', 0, 'mustRoll', false);
  update matches set state = jsonb_set(state, '{round}', r), turn = (r->'order'->>nidx)::uuid,
    deadline = case when mode = 'live' then now() + interval '45 seconds' end, updated_at = now() where id = p_id;
end $$;

create or replace function public.schocken_do_roll(p_id uuid, p_held boolean[]) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; r jsonb; lim int; d int[]; h boolean[]; i int;
begin
  select * into m from matches where id = p_id for update;
  r := m.state->'round'; lim := coalesce((r->>'maxRolls')::int, 3);
  if (r->>'rollNo')::int >= lim then raise exception 'Keine Würfe mehr'; end if;
  d := array[(r->'dice'->>0)::int, (r->'dice'->>1)::int, (r->'dice'->>2)::int];
  h := case when (r->>'rollNo')::int = 0 then '{f,f,f}' else coalesce(p_held, '{f,f,f}') end;
  if (r->>'mustRoll')::boolean then h := array[(r->'held'->>0)::boolean, (r->'held'->>1)::boolean, (r->'held'->>2)::boolean]; end if;
  if array_length(h, 1) <> 3 then raise exception 'Ungültig'; end if;
  if (r->>'rollNo')::int > 0 and h = '{t,t,t}' then raise exception 'Alle Würfel gehalten – dann lieber stehen bleiben'; end if;
  for i in 1..3 loop if not h[i] then d[i] := 1 + floor(random() * 6)::int; end if; end loop;
  r := r || jsonb_build_object('dice', to_jsonb(d), 'held', to_jsonb(h), 'rollNo', (r->>'rollNo')::int + 1, 'mustRoll', false);
  perform match_log(p_id, m.turn, 'roll', jsonb_build_object('dice', to_jsonb(d), 'held', to_jsonb(h), 'rollNo', r->'rollNo'));
  update matches set state = jsonb_set(state, '{round}', r), updated_at = now(),
    deadline = case when mode = 'live' then now() + interval '45 seconds' end where id = p_id;
  if (r->>'rollNo')::int >= lim then perform schocken_finish_turn(p_id); end if;
end $$;

create or replace function public.schocken_check(p_id uuid) returns matches
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id and game = 'schocken' for update;
  if not found or m.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  if m.turn is distinct from auth.uid() then raise exception 'Du bist nicht dran'; end if;
  return m;
end $$;

create or replace function public.schocken_roll(p_id uuid, p_held boolean[] default null) returns void
language plpgsql security definer set search_path = public as $$
begin perform schocken_check(p_id); perform schocken_do_roll(p_id, p_held); end $$;

create or replace function public.schocken_stand(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  m := schocken_check(p_id);
  if (m.state->'round'->>'rollNo')::int = 0 then raise exception 'Erst würfeln'; end if;
  if (m.state->'round'->>'mustRoll')::boolean then raise exception 'Nach dem Drehen musst du die andere Sechs nochmal würfeln'; end if;
  perform schocken_finish_turn(p_id);
end $$;

-- Sechsen drehen: zwei Sechsen → eine wird zur Eins (gehalten), die andere muss neu gewürfelt werden
create or replace function public.schocken_flip(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; r jsonb; d int[]; h boolean[]; a int := 0; b int := 0; i int;
begin
  m := schocken_check(p_id);
  if not (m.settings->>'flip6')::boolean then raise exception 'Sechsen drehen ist aus'; end if;
  r := m.state->'round';
  if (r->>'rollNo')::int = 0 or (r->>'rollNo')::int >= coalesce((r->>'maxRolls')::int, 3) then raise exception 'Drehen nur, wenn du noch würfeln darfst'; end if;
  d := array[(r->'dice'->>0)::int, (r->'dice'->>1)::int, (r->'dice'->>2)::int];
  h := array[(r->'held'->>0)::boolean, (r->'held'->>1)::boolean, (r->'held'->>2)::boolean];
  for i in 1..3 loop if d[i] = 6 then if a = 0 then a := i; elsif b = 0 then b := i; end if; end if; end loop;
  if b = 0 then raise exception 'Dafür brauchst du zwei Sechsen'; end if;
  d[a] := 1; h[a] := true; h[b] := false;
  perform match_log(p_id, m.turn, 'flip', jsonb_build_object('dice', to_jsonb(d)));
  r := r || jsonb_build_object('dice', to_jsonb(d), 'held', to_jsonb(h), 'mustRoll', true);
  update matches set state = jsonb_set(state, '{round}', r), updated_at = now() where id = p_id;
end $$;

-- Zeit abgelaufen: würfeln falls nötig, dann stehen
create or replace function public.schocken_timeout(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id for update;
  if (m.state->'round'->>'rollNo')::int = 0 or (m.state->'round'->>'mustRoll')::boolean then perform schocken_do_roll(p_id, null); end if;
  select * into m from matches where id = p_id;
  if m.status = 'playing' and m.turn is not null and (m.state->'round'->>'rollNo')::int > 0 then perform schocken_finish_turn(p_id); end if;
end $$;

-- Jemand gibt in einer Gruppe auf: Deckel zurück in die Mitte, aus der Runde nehmen
create or replace function public.schocken_on_leave(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; u text := p_user::text; r jsonb; ord jsonb; was_turn boolean; active jsonb;
begin
  select * into m from matches where id = p_id for update;
  was_turn := m.turn = p_user;
  active := (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements_text(m.state->'active') a where a <> u);
  r := m.state->'round';
  ord := (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements_text(r->'order') a where a <> u);
  update matches set state = state || jsonb_build_object('active', active,
      'pot', (state->>'pot')::int + coalesce((state->'deckel'->>u)::int, 0), 'deckel', (state->'deckel') - u)
    where id = p_id;
  if jsonb_array_length(active) < 2 then
    -- Halbzeit kann nicht weiterlaufen: neu mit allen Verbliebenen
    perform schocken_new_half(p_id, (select array_agg(user_id order by seat) from match_players where match_id = p_id and not forfeited),
      (select user_id from match_players where match_id = p_id and not forfeited limit 1), (m.state->>'half')::int);
    return;
  end if;
  perform schocken_new_round(p_id, case when was_turn or true then (ord->>0)::uuid end);
end $$;

do $$ declare f text; begin
  foreach f in array array['schocken_new_round(uuid,uuid)','schocken_new_half(uuid,uuid[],uuid,int)','schocken_init(uuid)',
    'schocken_settle(uuid)','schocken_finish_turn(uuid)','schocken_do_roll(uuid,boolean[])','schocken_check(uuid)',
    'schocken_timeout(uuid)','schocken_on_leave(uuid,uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['schocken_roll(uuid,boolean[])','schocken_stand(uuid)','schocken_flip(uuid)','schocken_hand(int[])'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
