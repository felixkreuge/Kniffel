-- Kniffel Berlin – Schema, Sicherheit & Spiellogik (serverseitig, schummelsicher)

-- ───────────── Tabellen ─────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_.-]{3,20}$'),
  display_name text not null,
  cup text not null default 'hertha',
  dice jsonb not null default '{"preset":"hertha"}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  code text,
  mode text not null check (mode in ('duel', 'solo')),
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished', 'aborted')),
  rules jsonb not null default '{"extraBonus":true,"joker":true}'::jsonb,
  created_by uuid not null references public.profiles(id) on delete cascade,
  current_player uuid references public.profiles(id) on delete set null,
  round int not null default 1,
  roll_no int not null default 0,
  dice int[] not null default '{0,0,0,0,0}',
  held boolean[] not null default '{f,f,f,f,f}',
  winner uuid references public.profiles(id) on delete set null,
  rematch_id uuid references public.games(id) on delete set null,
  last_move jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index if not exists games_waiting_code on public.games(code) where status = 'waiting';

create table if not exists public.game_players (
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seat int not null,
  scores jsonb not null default '{}'::jsonb,
  kniffel_bonus int not null default 0,
  total int not null default 0,
  joined_at timestamptz not null default now(),
  primary key (game_id, user_id)
);
create index if not exists game_players_user on public.game_players(user_id);

create table if not exists public.rolls (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  round int not null,
  roll_no int not null,
  dice int[] not null,
  held boolean[] not null,
  created_at timestamptz not null default now()
);
create index if not exists rolls_user on public.rolls(user_id);
create index if not exists rolls_game on public.rolls(game_id);

-- ───────────── Profil bei Registrierung ─────────────
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare u text := coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1));
begin
  insert into public.profiles(id, username, display_name) values (new.id, lower(u), u);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────── Regeln ─────────────
create or replace function public.kniffel_categories() returns text[]
language sql immutable as $$
  select array['ones','twos','threes','fours','fives','sixes','threeKind','fourKind','fullHouse',
               'smallStraight','largeStraight','kniffel','chance']
$$;

create or replace function public.kniffel_score(d int[], cat text, joker boolean default false) returns int
language plpgsql immutable as $$
declare c int[] := array[0,0,0,0,0,0]; s int := 0; mx int := 0; v int;
begin
  if coalesce(array_length(d, 1), 0) <> 5 then return 0; end if;
  foreach v in array d loop
    if v is null or v < 1 or v > 6 then return 0; end if;
    c[v] := c[v] + 1; s := s + v;
  end loop;
  for v in 1..6 loop mx := greatest(mx, c[v]); end loop;
  case cat
    when 'ones' then return c[1];
    when 'twos' then return c[2] * 2;
    when 'threes' then return c[3] * 3;
    when 'fours' then return c[4] * 4;
    when 'fives' then return c[5] * 5;
    when 'sixes' then return c[6] * 6;
    when 'threeKind' then return case when mx >= 3 then s else 0 end;
    when 'fourKind' then return case when mx >= 4 then s else 0 end;
    when 'fullHouse' then return case when joker or (3 = any(c) and 2 = any(c)) then 25 else 0 end;
    when 'smallStraight' then return case when joker
        or (c[1] > 0 and c[2] > 0 and c[3] > 0 and c[4] > 0)
        or (c[2] > 0 and c[3] > 0 and c[4] > 0 and c[5] > 0)
        or (c[3] > 0 and c[4] > 0 and c[5] > 0 and c[6] > 0) then 30 else 0 end;
    when 'largeStraight' then return case when joker
        or (c[2] > 0 and c[3] > 0 and c[4] > 0 and c[5] > 0 and (c[1] > 0 or c[6] > 0)) then 40 else 0 end;
    when 'kniffel' then return case when mx = 5 then 50 else 0 end;
    when 'chance' then return s;
    else raise exception 'Unbekannte Kategorie: %', cat;
  end case;
end $$;

create or replace function public.kniffel_total(scores jsonb, bonus int) returns int
language sql immutable as $$
  select coalesce(up, 0) + case when coalesce(up, 0) >= 63 then 35 else 0 end + coalesce(low, 0) + coalesce(bonus, 0)
  from (
    select sum(case when key in ('ones','twos','threes','fours','fives','sixes') then value::text::int end) up,
           sum(case when key not in ('ones','twos','threes','fours','fives','sixes') then value::text::int end) low
    from jsonb_each(scores)
  ) t
$$;

create or replace function public.is_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.game_players where game_id = g and user_id = auth.uid())
$$;

create or replace function public.kniffel_rules(p jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'extraBonus', coalesce((p->>'extraBonus')::boolean, true),
    'joker', coalesce((p->>'joker')::boolean, true))
$$;

create or replace function public.new_game_code() returns text
language plpgsql volatile set search_path = public as $$
declare chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..4 loop c := c || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
    exit when not exists (select 1 from public.games where code = c and status = 'waiting');
  end loop;
  return c;
end $$;

-- ───────────── Spielzüge (RPC) ─────────────
create or replace function public.create_game(p_mode text, p_rules jsonb default null, p_opponent uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g uuid; starter uuid;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if p_mode not in ('duel', 'solo') then raise exception 'Unbekannter Modus'; end if;
  if p_opponent is not null then
    if p_mode <> 'duel' then raise exception 'Gegner nur im Duell'; end if;
    if p_opponent = me then raise exception 'Du kannst nicht gegen dich selbst spielen'; end if;
    if not exists (select 1 from profiles where id = p_opponent) then raise exception 'Spieler nicht gefunden'; end if;
    starter := case when random() < 0.5 then me else p_opponent end;
    insert into games(mode, status, rules, created_by, current_player)
      values ('duel', 'playing', kniffel_rules(p_rules), me, starter) returning id into g;
    insert into game_players(game_id, user_id, seat) values (g, me, 0), (g, p_opponent, 1);
    return g;
  end if;
  insert into games(code, mode, status, rules, created_by, current_player)
    values (case when p_mode = 'duel' then new_game_code() end, p_mode,
            case when p_mode = 'solo' then 'playing' else 'waiting' end,
            kniffel_rules(p_rules), me, case when p_mode = 'solo' then me end)
    returning id into g;
  insert into game_players(game_id, user_id, seat) values (g, me, 0);
  return g;
end $$;

create or replace function public.join_game(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; c text := upper(trim(p_code)); gid uuid;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select * into gr from games where code = c and status = 'waiting' for update;
  if not found then
    select g.id into gid from games g join game_players p on p.game_id = g.id and p.user_id = me
      where g.code = c order by g.created_at desc limit 1;
    if gid is not null then return gid; end if;
    raise exception 'Spiel nicht gefunden oder schon voll';
  end if;
  if gr.created_by = me then return gr.id; end if;
  insert into game_players(game_id, user_id, seat) values (gr.id, me, 1);
  update games set status = 'playing', updated_at = now(),
    current_player = case when random() < 0.5 then gr.created_by else me end,
    last_move = jsonb_build_object('type', 'join', 'by', me)
    where id = gr.id;
  return gr.id;
end $$;

create or replace function public.set_held(p_game uuid, p_held boolean[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(array_length(p_held, 1), 0) <> 5 then raise exception 'Ungültig'; end if;
  update games set held = p_held, updated_at = now()
    where id = p_game and status = 'playing' and current_player = auth.uid() and roll_no between 1 and 2;
end $$;

create or replace function public.roll_dice(p_game uuid, p_held boolean[] default null) returns games
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; h boolean[]; nd int[] := '{0,0,0,0,0}'; i int;
begin
  select * into gr from games where id = p_game for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  if gr.current_player is distinct from me then raise exception 'Du bist nicht dran'; end if;
  if gr.roll_no >= 3 then raise exception 'Keine Würfe mehr – trag was ein'; end if;
  h := case when gr.roll_no = 0 then '{f,f,f,f,f}'::boolean[] else coalesce(p_held, gr.held) end;
  if coalesce(array_length(h, 1), 0) <> 5 then raise exception 'Ungültige Auswahl'; end if;
  if gr.roll_no > 0 and h = '{t,t,t,t,t}'::boolean[] then raise exception 'Alle Würfel gehalten'; end if;
  for i in 1..5 loop
    nd[i] := case when h[i] then gr.dice[i] else 1 + floor(random() * 6)::int end;
  end loop;
  update games set dice = nd, held = h, roll_no = roll_no + 1, updated_at = now(),
    last_move = jsonb_build_object('type', 'roll', 'by', me, 'roll', gr.roll_no + 1)
    where id = p_game returning * into gr;
  insert into rolls(game_id, user_id, round, roll_no, dice, held) values (p_game, me, gr.round, gr.roll_no, nd, h);
  return gr;
end $$;

create or replace function public.score_category(p_game uuid, p_cat text) returns games
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; isk boolean; jk boolean; pts int; bon int;
        ns jsonb; nxt uuid; open_left int; top_uid uuid; top_total int; second_total int;
begin
  select * into gr from games where id = p_game for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  if gr.current_player is distinct from me then raise exception 'Du bist nicht dran'; end if;
  if gr.roll_no < 1 then raise exception 'Erst würfeln'; end if;
  if not (p_cat = any(kniffel_categories())) then raise exception 'Unbekannte Kategorie'; end if;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if pr.scores ? p_cat then raise exception 'Feld schon belegt'; end if;

  isk := gr.dice[1] = all(gr.dice) and gr.dice[1] between 1 and 6;
  jk := coalesce((gr.rules->>'joker')::boolean, true) and isk and pr.scores ? 'kniffel';
  pts := kniffel_score(gr.dice, p_cat, jk);
  bon := case when coalesce((gr.rules->>'extraBonus')::boolean, true) and isk
              and (pr.scores->>'kniffel')::int = 50 then 100 else 0 end;
  ns := pr.scores || jsonb_build_object(p_cat, pts);
  update game_players set scores = ns, kniffel_bonus = kniffel_bonus + bon,
    total = kniffel_total(ns, kniffel_bonus + bon) where game_id = p_game and user_id = me;

  select coalesce(sum(13 - (select count(*) from jsonb_object_keys(scores))), 0) into open_left
    from game_players where game_id = p_game;

  if open_left = 0 then
    select user_id, total into top_uid, top_total from game_players where game_id = p_game order by total desc limit 1;
    select total into second_total from game_players where game_id = p_game order by total desc offset 1 limit 1;
    update games set status = 'finished', finished_at = now(), updated_at = now(), current_player = null,
      roll_no = 0, held = '{f,f,f,f,f}',
      winner = case when second_total is not null and second_total = top_total then null else top_uid end,
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game returning * into gr;
  else
    select user_id into nxt from game_players where game_id = p_game and user_id <> me limit 1;
    update games set current_player = coalesce(nxt, me), roll_no = 0, held = '{f,f,f,f,f}', updated_at = now(),
      round = (select min((select count(*) from jsonb_object_keys(scores)))::int + 1 from game_players where game_id = p_game),
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game returning * into gr;
  end if;
  return gr;
end $$;

create or replace function public.forfeit_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; other uuid;
begin
  select * into gr from games where id = p_game for update;
  if not found or not exists (select 1 from game_players where game_id = p_game and user_id = me) then
    raise exception 'Spiel nicht gefunden';
  end if;
  if gr.status in ('finished', 'aborted') then return; end if;
  select user_id into other from game_players where game_id = p_game and user_id <> me limit 1;
  if gr.status = 'waiting' or gr.mode = 'solo' or other is null then
    update games set status = 'aborted', updated_at = now(), finished_at = now() where id = p_game;
  else
    update games set status = 'finished', winner = other, current_player = null, updated_at = now(), finished_at = now(),
      last_move = jsonb_build_object('type', 'forfeit', 'by', me) where id = p_game;
  end if;
end $$;

create or replace function public.rematch(p_game uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; other uuid; g uuid;
begin
  select * into gr from games where id = p_game for update;
  if not found or not exists (select 1 from game_players where game_id = p_game and user_id = me) then
    raise exception 'Spiel nicht gefunden';
  end if;
  if gr.status <> 'finished' then raise exception 'Spiel ist noch nicht vorbei'; end if;
  if gr.rematch_id is not null then return gr.rematch_id; end if;
  select user_id into other from game_players where game_id = p_game and user_id <> me limit 1;
  if other is null then
    insert into games(mode, status, rules, created_by, current_player)
      values ('solo', 'playing', gr.rules, me, me) returning id into g;
    insert into game_players(game_id, user_id, seat) values (g, me, 0);
  else
    insert into games(mode, status, rules, created_by, current_player)
      values ('duel', 'playing', gr.rules, me,
              -- Verlierer fängt an, bei Unentschieden Zufall
              coalesce(case when gr.winner = me then other when gr.winner = other then me end,
                       case when random() < 0.5 then me else other end))
      returning id into g;
    insert into game_players(game_id, user_id, seat) values (g, me, 0), (g, other, 1);
  end if;
  update games set rematch_id = g, updated_at = now() where id = p_game;
  return g;
end $$;

-- ───────────── Statistiken ─────────────
create or replace function public.player_stats(p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := coalesce(p_user, auth.uid()); res jsonb;
begin
  if u is null then raise exception 'Nicht eingeloggt'; end if;
  with fin as (
    select g.id, g.mode, g.winner, g.finished_at, p.total, p.scores, p.kniffel_bonus,
      (select o.user_id from game_players o where o.game_id = g.id and o.user_id <> u limit 1) opp,
      (select o.total from game_players o where o.game_id = g.id and o.user_id <> u limit 1) opp_total
    from games g join game_players p on p.game_id = g.id and p.user_id = u
    where g.status = 'finished'
  ), my_rolls as (
    select * from rolls where user_id = u
  ), faces as (
    select d.v, count(*) n from my_rolls r, unnest(r.dice, r.held) as d(v, h) where not d.h group by d.v
  ), cats as (
    select c.cat, avg((f.scores->>c.cat)::int) avg_pts,
           count(*) filter (where (f.scores->>c.cat)::int = 0) zeros,
           count(*) filter (where (f.scores->>c.cat)::int > 0) hits,
           count(f.scores->>c.cat) n
    from unnest(kniffel_categories()) as c(cat) left join fin f on f.scores ? c.cat group by c.cat
  ), turns as (
    select game_id, round, max(roll_no) rolls from my_rolls group by game_id, round
  )
  select jsonb_build_object(
    'games', (select count(*) from fin),
    'duels', (select count(*) from fin where mode = 'duel'),
    'wins', (select count(*) from fin where mode = 'duel' and winner = u),
    'losses', (select count(*) from fin where mode = 'duel' and winner is not null and winner <> u),
    'draws', (select count(*) from fin where mode = 'duel' and winner is null),
    'best', (select max(total) from fin),
    'avg', (select round(avg(total), 1) from fin),
    'upperBonusRate', (select round(avg(case when (select sum(value::text::int) from jsonb_each(scores)
        where key in ('ones','twos','threes','fours','fives','sixes')) >= 63 then 1.0 else 0 end), 3) from fin),
    'kniffels', (select count(*) from fin where (scores->>'kniffel')::int = 50)
                + (select coalesce(sum(kniffel_bonus / 100), 0) from fin),
    'kniffelRolls', (select count(*) from my_rolls where dice[1] = all(dice)),
    'rolls', (select count(*) from my_rolls),
    'diceRolled', (select coalesce(sum(n), 0) from faces),
    'faces', (select jsonb_object_agg(v::text, n) from faces),
    'avgRollsPerTurn', (select round(avg(rolls), 2) from turns),
    'categories', (select jsonb_object_agg(cat, jsonb_build_object('avg', round(coalesce(avg_pts, 0), 1),
        'zeros', zeros, 'hits', hits, 'n', n)) from cats),
    'history', (select coalesce(jsonb_agg(h order by h->>'at'), '[]'::jsonb) from (
        select jsonb_build_object('id', id, 'at', finished_at, 'total', total, 'mode', mode,
          'opp', (select display_name from profiles where id = opp), 'oppTotal', opp_total,
          'result', case when mode = 'solo' then 'solo' when winner = u then 'win' when winner is null then 'draw' else 'loss' end) h
        from fin order by finished_at desc limit 40) x),
    'opponents', (select coalesce(jsonb_agg(o order by (o->>'games')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('id', opp, 'name', (select display_name from profiles where id = opp),
          'games', count(*), 'wins', count(*) filter (where winner = u),
          'losses', count(*) filter (where winner = opp), 'best', max(total)) o
        from fin where mode = 'duel' and opp is not null group by opp) y)
  ) into res;
  return res;
end $$;

create or replace function public.username_taken(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where username = lower(trim(p_username)))
$$;

-- ───────────── Row Level Security ─────────────
alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.game_players enable row level security;
alter table public.rolls enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (true);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists games_read on public.games;
create policy games_read on public.games for select to authenticated using (public.is_member(id));
drop policy if exists players_read on public.game_players;
create policy players_read on public.game_players for select to authenticated using (public.is_member(game_id));
drop policy if exists rolls_read on public.rolls;
create policy rolls_read on public.rolls for select to authenticated
  using (user_id = (select auth.uid()) or public.is_member(game_id));

revoke all on public.profiles, public.games, public.game_players, public.rolls from anon, authenticated;
grant select on public.profiles, public.games, public.game_players, public.rolls to authenticated;
grant update (cup, dice) on public.profiles to authenticated;

do $$ declare f text; begin
  foreach f in array array['create_game(text,jsonb,uuid)','join_game(text)','set_held(uuid,boolean[])',
    'roll_dice(uuid,boolean[])','score_category(uuid,text)','forfeit_game(uuid)','rematch(uuid)',
    'player_stats(uuid)','is_member(uuid)','new_game_code()','handle_new_user()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
  end loop;
  foreach f in array array['create_game(text,jsonb,uuid)','join_game(text)','set_held(uuid,boolean[])',
    'roll_dice(uuid,boolean[])','score_category(uuid,text)','forfeit_game(uuid)','rematch(uuid)',
    'player_stats(uuid)','is_member(uuid)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  grant execute on function public.username_taken(text) to anon, authenticated;
end $$;

-- ───────────── Realtime ─────────────
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.games; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.game_players; exception when duplicate_object then null; end;
  end if;
end $$;
