-- Spielesaal: gemeinsame Basis für weitere Spiele + Schiffe versenken

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  game text not null check (game in ('ships', 'schocken', 'maumau', 'slf')),
  mode text not null default 'live' check (mode in ('live', 'async')),
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished', 'aborted')),
  code text,
  created_by uuid not null references public.profiles(id) on delete cascade,
  max_players int not null default 2 check (max_players between 2 and 6),
  settings jsonb not null default '{}'::jsonb,
  state jsonb not null default '{}'::jsonb,       -- öffentlicher Spielstand
  turn uuid references public.profiles(id) on delete set null,
  deadline timestamptz,
  stake int not null default 0 check (stake >= 0),
  pot int not null default 0,
  winners uuid[],
  rematch_id uuid references public.matches(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index if not exists matches_waiting_code on public.matches(code) where status = 'waiting';
create index if not exists matches_created_by on public.matches(created_by);
create index if not exists matches_turn on public.matches(turn);
create index if not exists matches_rematch on public.matches(rematch_id);

create table if not exists public.match_players (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seat int not null,
  score int not null default 0,
  public jsonb not null default '{}'::jsonb,       -- z. B. Kartenanzahl, Statistik-Zähler
  reward jsonb,
  forfeited boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (match_id, user_id)
);
create index if not exists match_players_user on public.match_players(user_id);

-- Nur der Spieler selbst sieht seine Daten (Hand, Schiffe, Antworten)
create table if not exists public.match_private (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  primary key (match_id, user_id)
);
create index if not exists match_private_user on public.match_private(user_id);
-- Niemand sieht das (Kartenstapel usw.)
create table if not exists public.match_hidden (
  match_id uuid primary key references public.matches(id) on delete cascade,
  data jsonb not null default '{}'::jsonb
);

create or replace function public.is_match_member(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.match_players where match_id = m and user_id = auth.uid())
$$;

alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.match_private enable row level security;
alter table public.match_hidden enable row level security;
drop policy if exists matches_read on public.matches;
create policy matches_read on public.matches for select to authenticated using (public.is_match_member(id));
drop policy if exists mplayers_read on public.match_players;
create policy mplayers_read on public.match_players for select to authenticated using (public.is_match_member(match_id));
drop policy if exists mprivate_read on public.match_private;
create policy mprivate_read on public.match_private for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.matches, public.match_players, public.match_private, public.match_hidden from anon, authenticated;
grant select on public.matches, public.match_players, public.match_private to authenticated;

-- Spielcode, eindeutig über Kniffel- und Saal-Spiele
create or replace function public.new_any_code() returns text
language plpgsql volatile set search_path = public as $$
declare chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..4 loop c := c || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
    exit when not exists (select 1 from games where code = c and status = 'waiting')
          and not exists (select 1 from matches where code = c and status = 'waiting');
  end loop;
  return c;
end $$;

-- ───────────── Gemeinsamer Ablauf ─────────────
create or replace function public.match_max(p_game text) returns int
language sql immutable as $$ select case when p_game = 'ships' then 2 else 6 end $$;

-- Start: Spiel-spezifische Vorbereitung
create or replace function public.match_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id for update;
  insert into match_private(match_id, user_id) select p_id, user_id from match_players where match_id = p_id on conflict do nothing;
  insert into match_hidden(match_id) values (p_id) on conflict do nothing;
  if not coalesce((select enabled from match_games where id = m.game), true) then raise exception 'Dieses Spiel ist gerade abgeschaltet'; end if;
  update matches set status = 'playing', updated_at = now(), code = null, started_at = now() where id = p_id;
  perform match_log(p_id, null, 'start', jsonb_build_object('players', (select jsonb_agg(user_id order by seat) from match_players where match_id = p_id),
    'mode', case when m.vs_bot then 'bot' else m.mode end, 'settings', m.settings));
  case m.game
    when 'ships' then perform ships_init(p_id);
    else execute format('select %I($1)', m.game || '_init') using p_id;
  end case;
end $$;

create or replace function public.match_take_stake(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; bal int;
begin
  select * into m from matches where id = p_id;
  if m.stake > 0 then
    select coins into bal from profiles where id = p_user for update;
    if bal < m.stake then raise exception 'Nicht genug Coins für den Einsatz (%)', m.stake; end if;
    update profiles set coins = coins - m.stake where id = p_user;
    update matches set pot = pot + m.stake where id = p_id;
  end if;
end $$;

create or replace function public.match_create(p_game text, p_mode text default 'live', p_settings jsonb default '{}'::jsonb,
  p_opponents uuid[] default null, p_max int default null, p_stake int default 0)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_id uuid; n int := coalesce(array_length(p_opponents, 1), 0); o uuid; i int := 0; mx int; g record;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select * into g from match_games where id = p_game;
  if not found then raise exception 'Unbekanntes Spiel'; end if;
  if not g.enabled then raise exception 'Dieses Spiel ist gerade abgeschaltet'; end if;
  if p_mode not in ('live', 'async', 'bot') then raise exception 'Unbekannter Modus'; end if;
  -- Gegen Bots: sofort los, ohne Einsatz und ohne Coins
  if p_mode = 'bot' then
    if not g.has_bot then raise exception 'Für dieses Spiel gibt es noch keinen Bot'; end if;
    mx := greatest(2, least(g.max_players, coalesce(p_max, 2)));
    insert into matches(game, mode, vs_bot, settings, created_by, max_players, stake)
      values (p_game, 'live', true, coalesce(p_settings, '{}'::jsonb), me, mx, 0) returning matches.id into v_id;
    insert into match_players(match_id, user_id, seat) values (v_id, me, 0);
    insert into match_players(match_id, user_id, seat, is_bot)
      select v_id, b.id, row_number() over (order by b.id), true from (select id from profiles where is_bot order by id limit mx - 1) b;
    perform match_init(v_id);
    return v_id;
  end if;
  if p_stake is null or p_stake < 0 or p_stake > 10000 then raise exception 'Einsatz 0 bis 10.000'; end if;
  mx := least(match_max(p_game), coalesce(p_max, match_max(p_game)));
  if n + 1 > match_max(p_game) then raise exception 'Maximal % Spieler', match_max(p_game); end if;
  if n > 0 then
    if me = any(p_opponents) then raise exception 'Du kannst nicht gegen dich selbst spielen'; end if;
    if (select count(distinct x) from unnest(p_opponents) x) <> n then raise exception 'Spieler doppelt'; end if;
    if (select count(*) from profiles where profiles.id = any(p_opponents)) <> n then raise exception 'Spieler nicht gefunden'; end if;
    mx := n + 1;
  end if;
  if mx < 2 then raise exception 'Mindestens 2 Spieler'; end if;
  insert into matches(game, mode, settings, created_by, max_players, stake, code)
    values (p_game, p_mode, coalesce(p_settings, '{}'::jsonb), me, mx, p_stake, case when n = 0 then new_any_code() end)
    returning matches.id into v_id;
  insert into match_players(match_id, user_id, seat) values (v_id, me, 0);
  perform match_take_stake(v_id, me);
  if n > 0 then
    -- Herausgeforderte zahlen ihren Einsatz beim Start; reicht es nicht, gilt 0 für alle
    foreach o in array p_opponents loop
      i := i + 1;
      insert into match_players(match_id, user_id, seat) values (v_id, o, i);
      begin perform match_take_stake(v_id, o);
      exception when others then raise exception '% hat nicht genug Coins für den Einsatz', (select display_name from profiles where profiles.id = o);
      end;
    end loop;
    perform match_init(v_id);
  end if;
  return v_id;
end $$;

create or replace function public.match_start(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id for update;
  if not found or m.created_by <> auth.uid() then raise exception 'Nur der Gastgeber kann starten'; end if;
  if m.status <> 'waiting' then return; end if;
  if (select count(*) from match_players where match_id = p_id) < 2 then raise exception 'Mindestens 2 Spieler'; end if;
  perform match_init(p_id);
end $$;

-- Code beitreten – für Kniffel-Spiele UND Saal-Spiele
create or replace function public.join_any(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c text := upper(trim(p_code)); m matches; g uuid;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if exists (select 1 from games where code = c and status = 'waiting')
     or exists (select 1 from games gg join game_players p on p.game_id = gg.id and p.user_id = me where gg.code = c) then
    return jsonb_build_object('kind', 'kniffel', 'id', join_game(c));
  end if;
  select * into m from matches where code = c and status = 'waiting' for update;
  if not found then raise exception 'Spiel nicht gefunden oder schon gestartet'; end if;
  if exists (select 1 from match_players where match_id = m.id and user_id = me) then
    return jsonb_build_object('kind', 'match', 'id', m.id);
  end if;
  if (select count(*) from match_players where match_id = m.id) >= m.max_players then raise exception 'Spiel ist schon voll'; end if;
  insert into match_players(match_id, user_id, seat) values (m.id, me, (select coalesce(max(seat), -1) + 1 from match_players where match_id = m.id));
  perform match_take_stake(m.id, me);
  update matches set updated_at = now() where id = m.id;
  if (select count(*) from match_players where match_id = m.id) >= m.max_players then perform match_init(m.id); end if;
  return jsonb_build_object('kind', 'match', 'id', m.id);
end $$;

-- Ende: Belohnungen + Pott
create or replace function public.match_finish(p_id uuid, p_winners uuid[], p_paid boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; p record; n int; w int := coalesce(array_length(p_winners, 1), 0); share int;
begin
  select * into m from matches where id = p_id for update;
  if m.status <> 'playing' then return; end if;
  select count(*) into n from match_players where match_id = p_id;
  update matches set status = 'finished', winners = p_winners, turn = null, deadline = null, finished_at = now(), updated_at = now() where id = p_id;
  share := case when w > 0 then m.pot / w else 0 end;
  perform match_log(p_id, null, 'end', jsonb_build_object('winners', to_jsonb(p_winners), 'paid', p_paid,
    'minutes', round(extract(epoch from now() - coalesce(m.started_at, m.created_at)) / 60.0, 1)));
  for p in select * from match_players where match_id = p_id and reward is null loop
    if p.is_bot then
      update match_players set reward = jsonb_build_object('coins', 0, 'xp', 0) where match_id = p_id and user_id = p.user_id;
    elsif m.vs_bot then -- gegen Bots: keine Coins, halbe XP
      update match_players set reward = case when p.forfeited then jsonb_build_object('coins', 0, 'xp', 0)
        else grant_reward(p.user_id, 0, case when p.user_id = any(p_winners) and p_paid then 60 else 20 end, 'game',
          jsonb_build_object('match', p_id, 'game', m.game, 'win', p.user_id = any(p_winners), 'bot', true)) end
        where match_id = p_id and user_id = p.user_id;
    elsif p.forfeited then
      update match_players set reward = jsonb_build_object('coins', 0, 'xp', 0) where match_id = p_id and user_id = p.user_id;
    elsif p.user_id = any(p_winners) and not p_paid then
      update match_players set reward = jsonb_build_object('coins', 0, 'xp', 0, 'note', 'zu früh aufgegeben', 'pot', case when w > 0 then m.pot / w else 0 end)
        where match_id = p_id and user_id = p.user_id;
    elsif p.user_id = any(p_winners) then
      update match_players set reward = grant_reward(p.user_id, 40 + 15 * (n - 2), 120, 'game', jsonb_build_object('match', p_id, 'game', m.game, 'win', true))
        || jsonb_build_object('pot', share) where match_id = p_id and user_id = p.user_id;
    else
      update match_players set reward = grant_reward(p.user_id, 10, 40, 'game', jsonb_build_object('match', p_id, 'game', m.game, 'win', false))
        where match_id = p_id and user_id = p.user_id;
    end if;
  end loop;
  if m.pot > 0 and w > 0 then
    update profiles set coins = coins + share where id = any(p_winners);
    insert into coin_log(user_id, amount, reason, meta) select x, share, 'pot', jsonb_build_object('match', p_id) from unnest(p_winners) x;
  elsif m.pot > 0 then -- niemand gewonnen: Einsätze zurück
    update profiles set coins = coins + m.stake where id in (select user_id from match_players where match_id = p_id);
  end if;
  update matches set pot = 0 where id = p_id;
end $$;

-- Verlassen/Aufgeben
create or replace function public.match_leave(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; left_ids uuid[];
begin
  select * into m from matches where id = p_id for update;
  if not found or not exists (select 1 from match_players where match_id = p_id and user_id = me) then raise exception 'Spiel nicht gefunden'; end if;
  if m.status in ('finished', 'aborted') then return; end if;
  if m.status = 'waiting' then
    if m.stake > 0 then update profiles set coins = coins + m.stake where id = me; update matches set pot = pot - m.stake where id = p_id; end if;
    if m.created_by = me then
      update profiles set coins = coins + m.stake where id in (select user_id from match_players where match_id = p_id and user_id <> me) and m.stake > 0;
      update matches set status = 'aborted', pot = 0, updated_at = now() where id = p_id;
    else
      delete from match_players where match_id = p_id and user_id = me;
      update matches set updated_at = now() where id = p_id;
    end if;
    return;
  end if;
  update match_players set forfeited = true where match_id = p_id and user_id = me;
  perform match_log(p_id, me, 'leave', jsonb_build_object('progress', coalesce((m.state->>'progress')::int, 0)));
  select array_agg(user_id) into left_ids from match_players where match_id = p_id and not forfeited;
  -- gegen Bots: Mensch weg = Partie vorbei
  if m.vs_bot and not exists (select 1 from match_players where match_id = p_id and not forfeited and not is_bot) then
    perform match_finish(p_id, left_ids, false); return;
  end if;
  if coalesce(array_length(left_ids, 1), 0) <= 1 then
    perform match_finish(p_id, left_ids, coalesce((m.state->>'progress')::int, 0) >= 10);
  else
    execute format('select %I($1, $2)', m.game || '_on_leave') using p_id, me;
  end if;
end $$;

create or replace function public.match_rematch(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; v_id uuid; p record;
begin
  select * into m from matches where id = p_id for update;
  if not found or not exists (select 1 from match_players where match_id = p_id and user_id = me) then raise exception 'Spiel nicht gefunden'; end if;
  if m.status <> 'finished' then raise exception 'Spiel läuft noch'; end if;
  if m.rematch_id is not null then return m.rematch_id; end if;
  insert into matches(game, mode, vs_bot, settings, created_by, max_players, stake)
    values (m.game, m.mode, m.vs_bot, m.settings, me, (select count(*) from match_players where match_id = p_id), m.stake) returning matches.id into v_id;
  for p in select * from match_players where match_id = p_id order by seat loop
    insert into match_players(match_id, user_id, seat, is_bot) values (v_id, p.user_id, p.seat, p.is_bot);
    begin perform match_take_stake(v_id, p.user_id);
    exception when others then raise exception '% hat nicht genug Coins für den Einsatz', (select display_name from profiles where profiles.id = p.user_id);
    end;
  end loop;
  perform match_init(v_id);
  update matches set rematch_id = v_id where matches.id = p_id;
  return v_id;
end $$;

-- Zeitlimits durchsetzen (wird von den Clients regelmäßig aufgerufen)
create or replace function public.match_tick(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id;
  if not found or m.status <> 'playing' or m.deadline is null or m.deadline > now() then return; end if;
  execute format('select %I($1)', m.game || '_timeout') using p_id;
end $$;

-- ───────────── ⚓ Schiffe versenken ─────────────
-- Feld 10×10 (x,y 0..9). Flotte 5,4,3,3,2. Einstellungen: touch (Berühren erlaubt), again (Treffer = nochmal), salvo
create or replace function public.ships_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update matches set state = jsonb_build_object('phase', 'place', 'ready', '{}'::jsonb, 'shots', '{}'::jsonb, 'sunk', '{}'::jsonb, 'left', 0),
    settings = jsonb_build_object('touch', coalesce((settings->>'touch')::boolean, false), 'again', coalesce((settings->>'again')::boolean, true),
      'salvo', coalesce((settings->>'salvo')::boolean, false)),
    turn = null, deadline = case when mode = 'live' then now() + interval '3 minutes' end
  where id = p_id;
end $$;

-- Zellen eines Schiffs
create or replace function public.ships_cells(s jsonb) returns int[]
language sql immutable as $$
  select array_agg(((s->>'y')::int + case when s->>'dir' = 'v' then i else 0 end) * 10 + (s->>'x')::int + case when s->>'dir' = 'v' then 0 else i end)
  from generate_series(0, (s->>'len')::int - 1) i
$$;

create or replace function public.ships_validate(p_ships jsonb, p_touch boolean) returns void
language plpgsql immutable as $$
declare s jsonb; used int[] := '{}'; c int; cells int[]; lens int[]; n int; x int; y int; len int;
begin
  if jsonb_typeof(p_ships) <> 'array' or jsonb_array_length(p_ships) <> 5 then raise exception 'Genau 5 Schiffe'; end if;
  select array_agg((e->>'len')::int order by (e->>'len')::int desc) into lens from jsonb_array_elements(p_ships) e;
  if lens <> '{5,4,3,3,2}' then raise exception 'Flotte muss 5, 4, 3, 3, 2 sein'; end if;
  for s in select * from jsonb_array_elements(p_ships) loop
    x := (s->>'x')::int; y := (s->>'y')::int; len := (s->>'len')::int;
    if s->>'dir' not in ('h', 'v') or x < 0 or y < 0 or (s->>'dir' = 'h' and x + len > 10) or (s->>'dir' = 'v' and y + len > 10) or x > 9 or y > 9 then
      raise exception 'Schiff ragt aus dem Feld';
    end if;
    cells := ships_cells(s);
    foreach c in array cells loop
      if c = any(used) then raise exception 'Schiffe überlappen'; end if;
    end loop;
    if not p_touch then
      foreach c in array cells loop
        for n in select unnest(array[c - 10, c + 10]) union all select c - 1 where c % 10 > 0 union all select c + 1 where c % 10 < 9
                 union all select c - 11 where c % 10 > 0 union all select c - 9 where c % 10 < 9
                 union all select c + 9 where c % 10 > 0 union all select c + 11 where c % 10 < 9 loop
          if n = any(used) then raise exception 'Schiffe dürfen sich nicht berühren'; end if;
        end loop;
      end loop;
    end if;
    used := used || cells;
  end loop;
end $$;

create or replace function public.ships_place(p_id uuid, p_ships jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; ready jsonb; first uuid;
begin
  select * into m from matches where id = p_id and game = 'ships' for update;
  if not found or m.status <> 'playing' or m.state->>'phase' <> 'place' then raise exception 'Platzieren nicht möglich'; end if;
  if not exists (select 1 from match_players where match_id = p_id and user_id = me) then raise exception 'Nicht dein Spiel'; end if;
  perform ships_validate(p_ships, (m.settings->>'touch')::boolean);
  update match_private set data = jsonb_build_object('ships', p_ships) where match_id = p_id and user_id = me;
  perform match_log(p_id, me, 'place', jsonb_build_object('ships', p_ships));
  ready := (m.state->'ready') || jsonb_build_object(me::text, true);
  update matches set state = jsonb_set(state, '{ready}', ready), updated_at = now() where id = p_id;
  if (select count(*) from jsonb_object_keys(ready)) = 2 then
    select user_id into first from match_players where match_id = p_id order by random() limit 1;
    update matches set state = state || jsonb_build_object('phase', 'battle', 'left', 1), turn = first,
      deadline = case when mode = 'live' then now() + interval '60 seconds' end, updated_at = now() where id = p_id;
    perform ships_refresh_left(p_id);
  end if;
end $$;

-- Salve: Schüsse = eigene noch schwimmende Schiffe
create or replace function public.ships_refresh_left(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id;
  update matches set state = jsonb_set(state, '{left}', to_jsonb(case when (settings->>'salvo')::boolean
    then 5 - coalesce(jsonb_array_length(state->'sunk'->(turn::text)), 0) else 1 end)) where id = p_id;
end $$;

create or replace function public.ships_fire(p_id uuid, p_user uuid, p_cell int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m matches; opp uuid; ships jsonb; s jsonb; hit boolean := false; sunk text; cells int[]; shots jsonb; mine jsonb; i int; c int; res text; all_sunk boolean; again boolean;
begin
  select * into m from matches where id = p_id for update;
  select user_id into opp from match_players where match_id = p_id and user_id <> p_user;
  select data->'ships' into ships from match_private where match_id = p_id and user_id = opp;
  mine := coalesce(m.state->'shots'->(p_user::text), '[]'::jsonb);
  if exists (select 1 from jsonb_array_elements(mine) e where (e->>0)::int = p_cell) then raise exception 'Da hast du schon hingeschossen'; end if;
  res := 'miss';
  for s in select * from jsonb_array_elements(ships) loop
    cells := ships_cells(s);
    if p_cell = any(cells) then
      hit := true; res := 'hit';
      -- versenkt, wenn alle Zellen getroffen
      if (select count(*) from unnest(cells) z where z = p_cell or exists (select 1 from jsonb_array_elements(mine) e where (e->>0)::int = z and e->>1 <> 'miss')) = array_length(cells, 1) then
        res := 'sunk'; sunk := (s->>'len') || ':' || (s->>'x') || ':' || (s->>'y') || ':' || (s->>'dir');
      end if;
    end if;
  end loop;
  mine := mine || jsonb_build_array(jsonb_build_array(p_cell, res));
  perform match_log(p_id, p_user, 'shot', jsonb_build_object('cell', p_cell, 'res', res, 'sunk', sunk));
  update matches set state = jsonb_set(state, array['shots', p_user::text], mine), updated_at = now() where id = p_id returning * into m;
  if sunk is not null then
    update matches set state = jsonb_set(state, array['sunk', opp::text], coalesce(state->'sunk'->(opp::text), '[]'::jsonb) || to_jsonb(sunk)) where id = p_id returning * into m;
  end if;
  update matches set state = jsonb_set(state, '{progress}', to_jsonb(coalesce((state->>'progress')::int, 0) + 1)) where id = p_id;
  update match_players set public = public || jsonb_build_object('shots', coalesce((public->>'shots')::int, 0) + 1,
    'hits', coalesce((public->>'hits')::int, 0) + case when hit then 1 else 0 end) where match_id = p_id and user_id = p_user;
  all_sunk := coalesce(jsonb_array_length(m.state->'sunk'->(opp::text)), 0) = 5;
  if all_sunk then
    update matches set state = state || jsonb_build_object('phase', 'over', 'fleets', (select jsonb_object_agg(user_id::text, data->'ships') from match_private where match_id = p_id))
      where id = p_id;
    perform match_finish(p_id, array[p_user]);
    return jsonb_build_object('result', res, 'sunk', sunk, 'won', true);
  end if;
  -- Zugwechsel
  again := (m.settings->>'again')::boolean and hit;
  if (m.settings->>'salvo')::boolean then
    if (m.state->>'left')::int > 1 then
      update matches set state = jsonb_set(state, '{left}', to_jsonb((state->>'left')::int - 1)) where id = p_id;
    else
      update matches set turn = opp where id = p_id; perform ships_refresh_left(p_id);
    end if;
  elsif not again then
    update matches set turn = opp where id = p_id;
  end if;
  update matches set deadline = case when mode = 'live' then now() + interval '60 seconds' end where id = p_id;
  return jsonb_build_object('result', res, 'sunk', sunk);
end $$;

create or replace function public.ships_shoot(p_id uuid, p_cell int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches;
begin
  select * into m from matches where id = p_id and game = 'ships' for update;
  if not found or m.status <> 'playing' or m.state->>'phase' <> 'battle' then raise exception 'Gerade kein Schießen möglich'; end if;
  if m.turn is distinct from me then raise exception 'Du bist nicht dran'; end if;
  if p_cell is null or p_cell not between 0 and 99 then raise exception 'Ungültiges Feld'; end if;
  return ships_fire(p_id, me, p_cell);
end $$;

-- Zeit abgelaufen: beim Platzieren zufällige Flotte, im Kampf zufälliger Schuss
create or replace function public.ships_random_fleet(p_touch boolean) returns jsonb
language plpgsql volatile set search_path = public as $$
declare fleet jsonb; lens int[] := '{5,4,3,3,2}'; tries int;
begin
  for tries in 1..500 loop
    begin
      select jsonb_agg(jsonb_build_object('len', l, 'dir', case when random() < 0.5 then 'h' else 'v' end,
        'x', floor(random() * 10)::int, 'y', floor(random() * 10)::int)) into fleet from unnest(lens) l;
      fleet := (select jsonb_agg(case when e->>'dir' = 'h' then jsonb_set(e, '{x}', to_jsonb(least((e->>'x')::int, 10 - (e->>'len')::int)))
                                      else jsonb_set(e, '{y}', to_jsonb(least((e->>'y')::int, 10 - (e->>'len')::int))) end) from jsonb_array_elements(fleet) e);
      perform ships_validate(fleet, p_touch);
      return fleet;
    exception when others then null;
    end;
  end loop;
  raise exception 'Keine Flotte gefunden';
end $$;

create or replace function public.ships_timeout(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; p record; c int;
begin
  select * into m from matches where id = p_id for update;
  if m.state->>'phase' = 'place' then
    for p in select * from match_players where match_id = p_id and not (m.state->'ready' ? user_id::text) loop
      update match_private set data = jsonb_build_object('ships', ships_random_fleet((m.settings->>'touch')::boolean)) where match_id = p_id and user_id = p.user_id;
      m.state := jsonb_set(m.state, '{ready}', (m.state->'ready') || jsonb_build_object(p.user_id::text, true));
    end loop;
    update matches set state = m.state || jsonb_build_object('phase', 'battle'),
      turn = (select user_id from match_players where match_id = p_id order by random() limit 1),
      deadline = now() + interval '60 seconds' where id = p_id;
    perform ships_refresh_left(p_id);
  elsif m.state->>'phase' = 'battle' then
    select x into c from generate_series(0, 99) x
      where not exists (select 1 from jsonb_array_elements(coalesce(m.state->'shots'->(m.turn::text), '[]')) e where (e->>0)::int = x)
      order by random() limit 1;
    perform ships_fire(p_id, m.turn, c);
  end if;
end $$;

create or replace function public.ships_on_leave(p_id uuid, p_user uuid) returns void
language plpgsql as $$ begin null; end $$; -- bei 2 Spielern endet das Spiel automatisch

-- Eigene Statistik der Saal-Spiele
create or replace function public.match_stats() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(game, x), '{}'::jsonb) from (
    select m.game, jsonb_build_object(
      'played', count(*), 'wins', count(*) filter (where auth.uid() = any(m.winners)),
      'shots', sum(coalesce((p.public->>'shots')::int, 0)), 'hits', sum(coalesce((p.public->>'hits')::int, 0)),
      'extra', jsonb_agg(p.public)) x
    from matches m join match_players p on p.match_id = m.id and p.user_id = auth.uid()
    where m.status = 'finished' group by m.game) t
$$;

-- ───────────── Rechte & Realtime ─────────────
do $$ declare f text; begin
  foreach f in array array['is_match_member(uuid)','new_any_code()','match_max(text)','match_init(uuid)','match_take_stake(uuid,uuid)',
    'match_finish(uuid,uuid[],boolean)','ships_init(uuid)','ships_cells(jsonb)','ships_validate(jsonb,boolean)','ships_refresh_left(uuid)',
    'ships_fire(uuid,uuid,int)','ships_random_fleet(boolean)','ships_timeout(uuid)','ships_on_leave(uuid,uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  grant execute on function public.is_match_member(uuid) to authenticated;
  foreach f in array array['match_create(text,text,jsonb,uuid[],int,int)','match_start(uuid)','join_any(text)','match_leave(uuid)',
    'match_rematch(uuid)','match_tick(uuid)','ships_place(uuid,jsonb)','ships_shoot(uuid,int)','match_stats()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.matches; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.match_players; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.match_private; exception when duplicate_object then null; end;
  end if;
end $$;
