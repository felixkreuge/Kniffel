-- Gruppenspiele bis 6 Spieler (live reihum oder unabhängig)
alter table public.games add column if not exists max_players int not null default 2;
do $$ begin
  alter table public.games add constraint games_max_players check (max_players between 2 and 6);
exception when duplicate_object then null; end $$;
alter table public.game_players add column if not exists forfeited boolean not null default false;

create or replace function public.award_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare gr games; p record; c int; x int; kn int; np int;
begin
  select * into gr from games where id = p_game;
  select count(*) into np from game_players where game_id = p_game;
  for p in select * from game_players where game_id = p_game and reward is null loop
    kn := case when (p.scores->>'kniffel')::int = 50 then 1 else 0 end + p.kniffel_bonus / 100;
    if gr.mode = 'solo' then
      c := p.total / 10 + kn * 20;
      x := p.total / 2;
    else
      c := 25 + p.total / 10 + kn * 20 + case when gr.winner = p.user_id then 50 + 20 * (np - 2) when gr.winner is null then 20 else 0 end;
      x := p.total + case when gr.winner = p.user_id then 150 else 50 end;
    end if;
    update game_players set reward = grant_reward(p.user_id, c, x, 'game',
      jsonb_build_object('game', p_game, 'total', p.total, 'kniffel', kn, 'win', gr.winner = p.user_id))
      where game_id = p_game and user_id = p.user_id;
  end loop;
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
    select user_id, total into top_uid, top_total from game_players where game_id = p_game and not forfeited order by total desc limit 1;
    select total into second_total from game_players where game_id = p_game and not forfeited order by total desc offset 1 limit 1;
    update games set status = 'finished', finished_at = now(), updated_at = now(), current_player = null,
      roll_no = 0, held = '{f,f,f,f,f}',
      winner = case when second_total is not null and second_total = top_total then null else top_uid end,
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game;
    perform award_game(p_game);
    select * into gr from games where id = p_game;
  else
    select user_id into nxt from game_players where game_id = p_game and user_id <> me and not forfeited
      order by case when seat > pr.seat then seat else seat + 100 end limit 1;
    update games set current_player = coalesce(nxt, me), roll_no = 0, held = '{f,f,f,f,f}', updated_at = now(),
      round = (select min((select count(*) from jsonb_object_keys(scores)))::int + 1 from game_players where game_id = p_game),
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game returning * into gr;
  end if;
  return gr;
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
  if (select count(*) from game_players where game_id = gr.id) >= gr.max_players then raise exception 'Spiel ist schon voll'; end if;
  insert into game_players(game_id, user_id, seat) values (gr.id, me, (select coalesce(max(seat), -1) + 1 from game_players where game_id = gr.id));
  if gr.max_players > 2 and (select count(*) from game_players where game_id = gr.id) < gr.max_players then
    update games set updated_at = now(), last_move = jsonb_build_object('type', 'join', 'by', me) where id = gr.id;
    return gr.id;
  end if;
  update games set status = 'playing', updated_at = now(),
    current_player = case when gr.mode = 'async' then null else (select user_id from game_players where game_id = gr.id order by random() limit 1) end,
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
    insert into game_players(game_id, user_id, seat)
      select g, user_id, row_number() over (order by seat) - 1 from game_players where game_id = p_game;
    if (select count(*) from game_players where game_id = g) > 2 and gr.mode <> 'async' then
      update games set current_player = (select user_id from game_players where game_id = g order by random() limit 1) where id = g;
    end if;
  end if;
  update games set rematch_id = g, updated_at = now() where id = p_game;
  return g;
end $$;

create or replace function public.player_stats(p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := coalesce(p_user, auth.uid()); res jsonb;
begin
  if u is null then raise exception 'Nicht eingeloggt'; end if;
  with fin as (
    select g.id, g.mode, g.winner, g.finished_at, p.total, p.scores, p.kniffel_bonus,
      (select o.user_id from game_players o where o.game_id = g.id and o.user_id <> u order by o.total desc limit 1) opp,
      (select max(o.total) from game_players o where o.game_id = g.id and o.user_id <> u) opp_total,
      (select count(*) from game_players o where o.game_id = g.id) np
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
          'opp', case when np > 2 then np || 'er-Runde' else (select display_name from profiles where id = opp) end, 'oppTotal', opp_total,
          'result', case when mode = 'solo' then 'solo' when winner = u then 'win' when winner is null then 'draw' else 'loss' end) h
        from fin order by finished_at desc limit 40) x),
    'opponents', (select coalesce(jsonb_agg(o order by (o->>'games')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('id', o.user_id, 'name', (select display_name from profiles where id = o.user_id),
          'games', count(*), 'wins', count(*) filter (where f.winner = u),
          'losses', count(*) filter (where f.winner = o.user_id), 'best', max(f.total)) o
        from fin f join game_players o on o.game_id = f.id and o.user_id <> u
        where f.mode <> 'solo' group by o.user_id) y)
  ) into res;
  return res;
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
    select user_id, total into top_uid, top_total from game_players where game_id = p_game and not forfeited order by total desc limit 1;
    select total into second_total from game_players where game_id = p_game and not forfeited order by total desc offset 1 limit 1;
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

-- Gruppe erstellen: mit Freunden direkt starten oder per Code (2–6 Plätze)
create or replace function public.create_group_game(p_mode text, p_rules jsonb default null, p_opponents uuid[] default null, p_max int default 6)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g uuid; n int := coalesce(array_length(p_opponents, 1), 0); o uuid; i int := 0;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if p_mode not in ('duel', 'async') then raise exception 'Unbekannter Modus'; end if;
  if n > 5 then raise exception 'Maximal 6 Spieler'; end if;
  if n > 0 then
    if me = any(p_opponents) then raise exception 'Du kannst nicht gegen dich selbst spielen'; end if;
    if (select count(distinct x) from unnest(p_opponents) x) <> n then raise exception 'Spieler doppelt'; end if;
    if (select count(*) from profiles where id = any(p_opponents)) <> n then raise exception 'Spieler nicht gefunden'; end if;
    insert into games(mode, status, rules, created_by, max_players)
      values (p_mode, 'playing', kniffel_rules(p_rules), me, n + 1) returning id into g;
    insert into game_players(game_id, user_id, seat) values (g, me, 0);
    foreach o in array p_opponents loop
      i := i + 1;
      insert into game_players(game_id, user_id, seat) values (g, o, i);
    end loop;
    if p_mode = 'duel' then
      update games set current_player = (select user_id from game_players where game_id = g order by random() limit 1) where id = g;
    end if;
    return g;
  end if;
  if p_max is null or p_max not between 2 and 6 then raise exception '2 bis 6 Spieler'; end if;
  insert into games(code, mode, status, rules, created_by, max_players)
    values (new_game_code(), p_mode, 'waiting', kniffel_rules(p_rules), me, p_max) returning id into g;
  insert into game_players(game_id, user_id, seat) values (g, me, 0);
  return g;
end $$;

-- Ersteller startet die Runde, sobald mindestens 2 da sind
create or replace function public.start_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games;
begin
  select * into gr from games where id = p_game for update;
  if not found or gr.created_by <> me then raise exception 'Nur der Ersteller kann starten'; end if;
  if gr.status <> 'waiting' then return; end if;
  if (select count(*) from game_players where game_id = p_game) < 2 then raise exception 'Mindestens 2 Spieler'; end if;
  update games set status = 'playing', updated_at = now(),
    current_player = case when gr.mode = 'async' then null else (select user_id from game_players where game_id = p_game order by random() limit 1) end,
    last_move = jsonb_build_object('type', 'start', 'by', me)
    where id = p_game;
end $$;

-- Aufgeben: in Gruppen spielen die anderen weiter; bleibt nur einer übrig, gewinnt er
create or replace function public.forfeit_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; left_n int; last_uid uuid; nxt uuid; progress int;
begin
  select * into gr from games where id = p_game for update;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if not found or pr.user_id is null then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status in ('finished', 'aborted') then return; end if;
  if gr.status = 'waiting' then
    if gr.created_by = me then
      update games set status = 'aborted', updated_at = now(), finished_at = now() where id = p_game;
    else
      delete from game_players where game_id = p_game and user_id = me;
      update games set updated_at = now() where id = p_game;
    end if;
    return;
  end if;
  if gr.mode = 'solo' then
    update games set status = 'aborted', updated_at = now(), finished_at = now() where id = p_game;
    return;
  end if;
  -- Offene Felder mit 0 füllen, damit das Spiel für die anderen sauber zu Ende geht
  update game_players set forfeited = true, reward = jsonb_build_object('coins', 0, 'xp', 0),
    scores = scores || (select coalesce(jsonb_object_agg(c, 0), '{}'::jsonb) from unnest(kniffel_categories()) c where not (scores ? c))
    where game_id = p_game and user_id = me;
  select count(*) into left_n from game_players where game_id = p_game and not forfeited;
  if left_n <= 1 then
    select user_id into last_uid from game_players where game_id = p_game and not forfeited limit 1;
    update games set status = 'finished', winner = last_uid, current_player = null, updated_at = now(), finished_at = now(),
      last_move = jsonb_build_object('type', 'forfeit', 'by', me) where id = p_game;
    if last_uid is not null then
      select count(*) into progress from game_players p, jsonb_object_keys(p.scores) where p.game_id = p_game and p.user_id = last_uid;
      if (case when gr.mode = 'async' then progress + 1 else gr.round end) >= 6 then
        update game_players set reward = grant_reward(last_uid, 40, 80, 'forfeit_win', jsonb_build_object('game', p_game))
          where game_id = p_game and user_id = last_uid;
      else
        update game_players set reward = jsonb_build_object('coins', 0, 'xp', 0, 'note', 'zu früh aufgegeben')
          where game_id = p_game and user_id = last_uid;
      end if;
    end if;
    return;
  end if;
  -- Gruppe läuft weiter
  if gr.mode <> 'async' and gr.current_player = me then
    select user_id into nxt from game_players where game_id = p_game and not forfeited
      order by case when seat > pr.seat then seat else seat + 100 end limit 1;
    update games set current_player = nxt, roll_no = 0, held = '{f,f,f,f,f}' where id = p_game;
  end if;
  update games set updated_at = now(), last_move = jsonb_build_object('type', 'forfeit', 'by', me) where id = p_game;
  -- Alle Verbliebenen schon fertig (unabhängig)? Dann auswerten
  if not exists (select 1 from game_players where game_id = p_game and not forfeited
                 and (select count(*) from jsonb_object_keys(scores)) < 13) then
    update games set status = 'finished', finished_at = now(), current_player = null,
      winner = (select case when count(*) filter (where total = mx) > 1 then null else (array_agg(user_id order by total desc))[1] end
                from (select user_id, total, max(total) over () mx from game_players where game_id = p_game and not forfeited) t)
      where id = p_game;
    perform award_game(p_game);
  end if;
end $$;

revoke all on function public.create_group_game(text, jsonb, uuid[], int), public.start_game(uuid) from public, anon;
grant execute on function public.create_group_game(text, jsonb, uuid[], int), public.start_game(uuid) to authenticated;
