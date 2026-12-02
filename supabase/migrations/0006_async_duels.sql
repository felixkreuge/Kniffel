-- Unabhängige Duelle (jeder spielt für sich, Auflösung am Ende)
alter table public.games drop constraint if exists games_mode_check;
alter table public.games add constraint games_mode_check check (mode in ('duel', 'solo', 'async'));
alter table public.game_players add column if not exists dice int[] not null default '{0,0,0,0,0}';
alter table public.game_players add column if not exists held boolean[] not null default '{f,f,f,f,f}';
alter table public.game_players add column if not exists roll_no int not null default 0;

create or replace function public.create_game(p_mode text, p_rules jsonb default null, p_opponent uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g uuid; starter uuid;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if p_mode not in ('duel', 'solo', 'async') then raise exception 'Unbekannter Modus'; end if;
  if p_opponent is not null then
    if p_mode = 'solo' then raise exception 'Gegner nur im Duell'; end if;
    if p_opponent = me then raise exception 'Du kannst nicht gegen dich selbst spielen'; end if;
    if not exists (select 1 from profiles where id = p_opponent) then raise exception 'Spieler nicht gefunden'; end if;
    starter := case when random() < 0.5 then me else p_opponent end;
    insert into games(mode, status, rules, created_by, current_player)
      values (p_mode, 'playing', kniffel_rules(p_rules), me, case when p_mode = 'async' then null else starter end) returning id into g;
    insert into game_players(game_id, user_id, seat) values (g, me, 0), (g, p_opponent, 1);
    return g;
  end if;
  insert into games(code, mode, status, rules, created_by, current_player)
    values (case when p_mode <> 'solo' then new_game_code() end, p_mode,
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
    current_player = case when gr.mode = 'async' then null when random() < 0.5 then gr.created_by else me end,
    last_move = jsonb_build_object('type', 'join', 'by', me)
    where id = gr.id;
  return gr.id;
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
      values (gr.mode, 'playing', gr.rules, me,
              -- Verlierer fängt an, bei Unentschieden Zufall; unabhängig: keiner „dran“
              case when gr.mode = 'async' then null else
              coalesce(case when gr.winner = me then other when gr.winner = other then me end,
                       case when random() < 0.5 then me else other end) end)
      returning id into g;
    insert into game_players(game_id, user_id, seat) values (g, me, 0), (g, other, 1);
  end if;
  update games set rematch_id = g, updated_at = now() where id = p_game;
  return g;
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
    if (case when gr.mode = 'async' then (select count(*) from game_players p, jsonb_object_keys(p.scores) where p.game_id = p_game and p.user_id = other) + 1 else gr.round end) >= 6 then
      update game_players set reward = grant_reward(other, 40, 80, 'forfeit_win', jsonb_build_object('game', p_game))
        where game_id = p_game and user_id = other;
    else
      update game_players set reward = jsonb_build_object('coins', 0, 'xp', 0, 'note', 'zu früh aufgegeben')
        where game_id = p_game and user_id = other;
    end if;
    update game_players set reward = jsonb_build_object('coins', 0, 'xp', 0) where game_id = p_game and user_id = me;
  end if;
end $$;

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
    'duels', (select count(*) from fin where mode <> 'solo'),
    'wins', (select count(*) from fin where mode <> 'solo' and winner = u),
    'losses', (select count(*) from fin where mode <> 'solo' and winner is not null and winner <> u),
    'draws', (select count(*) from fin where mode <> 'solo' and winner is null),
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
        from fin where mode <> 'solo' and opp is not null group by opp) y)
  ) into res;
  return res;
end $$;

create or replace function public.leaderboard() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'xp')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'name', p.display_name, 'xp', p.xp, 'level', level_for(p.xp), 'coins', p.coins,
      'cup', p.cup,
      'wins', (select count(*) from games g where g.winner = p.id and g.mode <> 'solo'),
      'games', (select count(*) from game_players gp join games g on g.id = gp.game_id where gp.user_id = p.id and g.status = 'finished')) x
    from profiles p order by p.xp desc limit 50
  ) t
$$;

-- ───────────── Unabhängiges Spiel: eigener Würfelstand je Spieler ─────────────
create or replace function public.async_roll(p_game uuid, p_held boolean[] default null) returns game_players
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; h boolean[]; nd int[] := '{0,0,0,0,0}'; i int; filled int;
begin
  select * into gr from games where id = p_game;
  if not found or gr.mode <> 'async' then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  select count(*) into filled from jsonb_object_keys(pr.scores);
  if filled >= 13 then raise exception 'Du bist schon fertig'; end if;
  if pr.roll_no >= 3 then raise exception 'Keine Würfe mehr – trag was ein'; end if;
  h := case when pr.roll_no = 0 then '{f,f,f,f,f}'::boolean[] else coalesce(p_held, pr.held) end;
  if coalesce(array_length(h, 1), 0) <> 5 then raise exception 'Ungültige Auswahl'; end if;
  if pr.roll_no > 0 and h = '{t,t,t,t,t}'::boolean[] then raise exception 'Alle Würfel gehalten'; end if;
  for i in 1..5 loop nd[i] := case when h[i] then pr.dice[i] else 1 + floor(random() * 6)::int end; end loop;
  update game_players set dice = nd, held = h, roll_no = roll_no + 1 where game_id = p_game and user_id = me returning * into pr;
  insert into rolls(game_id, user_id, round, roll_no, dice, held) values (p_game, me, filled + 1, pr.roll_no, nd, h);
  return pr;
end $$;

create or replace function public.async_score(p_game uuid, p_cat text) returns game_players
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; isk boolean; jk boolean; pts int; bon int; ns jsonb;
        open_left int; top_uid uuid; top_total int; second_total int;
begin
  select * into gr from games where id = p_game for update;
  if not found or gr.mode <> 'async' then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  if pr.roll_no < 1 then raise exception 'Erst würfeln'; end if;
  if not (p_cat = any(kniffel_categories())) then raise exception 'Unbekannte Kategorie'; end if;
  if pr.scores ? p_cat then raise exception 'Feld schon belegt'; end if;
  isk := pr.dice[1] = all(pr.dice) and pr.dice[1] between 1 and 6;
  jk := coalesce((gr.rules->>'joker')::boolean, true) and isk and pr.scores ? 'kniffel';
  pts := kniffel_score(pr.dice, p_cat, jk);
  bon := case when coalesce((gr.rules->>'extraBonus')::boolean, true) and isk and (pr.scores->>'kniffel')::int = 50 then 100 else 0 end;
  ns := pr.scores || jsonb_build_object(p_cat, pts);
  update game_players set scores = ns, kniffel_bonus = kniffel_bonus + bon, total = kniffel_total(ns, kniffel_bonus + bon),
    roll_no = 0, held = '{f,f,f,f,f}' where game_id = p_game and user_id = me returning * into pr;
  select coalesce(sum(13 - (select count(*) from jsonb_object_keys(scores))), 0) into open_left from game_players where game_id = p_game;
  if open_left = 0 and (select count(*) from game_players where game_id = p_game) >= 2 then
    select user_id, total into top_uid, top_total from game_players where game_id = p_game order by total desc limit 1;
    select total into second_total from game_players where game_id = p_game order by total desc offset 1 limit 1;
    update games set status = 'finished', finished_at = now(), updated_at = now(),
      winner = case when second_total = top_total then null else top_uid end,
      last_move = jsonb_build_object('type', 'async_done', 'by', me) where id = p_game;
    perform award_game(p_game);
    select * into pr from game_players where game_id = p_game and user_id = me;
  else
    update games set updated_at = now(),
      last_move = jsonb_build_object('type', case when (select count(*) from jsonb_object_keys(ns)) = 13 then 'async_done' else 'async_score' end, 'by', me)
      where id = p_game;
  end if;
  return pr;
end $$;

revoke all on function public.async_roll(uuid, boolean[]), public.async_score(uuid, text) from public, anon;
grant execute on function public.async_roll(uuid, boolean[]), public.async_score(uuid, text) to authenticated;
