-- 6er-Kniffel (6 Würfel, 20 Felder, Maxi-Yatzy-Regeln) + Zettel (am Tisch würfeln, am Handy eintragen)
-- rules.variant = 'six' schaltet eine Partie auf den 6er um; alles andere bleibt klassisch.

-- ───────────── Regeln ─────────────
create or replace function public.kniffel_rules(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when p->>'variant' = 'six' then '{"variant":"six","extraBonus":false,"joker":false}'::jsonb
    else jsonb_build_object(
      'extraBonus', coalesce((p->>'extraBonus')::boolean, true),
      'joker', coalesce((p->>'joker')::boolean, true)) end
$$;

create or replace function public.kniffel_dice(r jsonb) returns int
language sql immutable set search_path = public as $$ select case when r->>'variant' = 'six' then 6 else 5 end $$;

create or replace function public.kniffel_cats(r jsonb) returns text[]
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' then array['ones','twos','threes','fours','fives','sixes',
      'onePair','twoPairs','threePairs','threeKind','fourKind','fiveKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','kniffel']
    else kniffel_categories() end
$$;

-- Spiegel von scoreForSix (src/lib/scoring.ts), gesichert über src/lib/vectors6.json
create or replace function public.kniffel6_score(d int[], cat text) returns int
language plpgsql immutable set search_path = public as $$
declare c int[] := array[0,0,0,0,0,0]; s int := 0; v int;
  p int[] := '{}'; k3 int[] := '{}'; k4 int := 0; k5 int := 0; k6 int := 0; o int;
begin
  if coalesce(array_length(d, 1), 0) <> 6 then return 0; end if;
  foreach v in array d loop
    if v is null or v < 1 or v > 6 then return 0; end if;
    c[v] := c[v] + 1; s := s + v;
  end loop;
  -- höchste Zahl zuerst
  for v in reverse 6..1 loop
    if c[v] >= 2 then p := p || v; end if;
    if c[v] >= 3 then k3 := k3 || v; end if;
    if c[v] >= 4 then k4 := v; end if;
    if c[v] >= 5 then k5 := v; end if;
    if c[v] = 6 then k6 := v; end if;
  end loop;
  case cat
    when 'ones' then return c[1];
    when 'twos' then return c[2] * 2;
    when 'threes' then return c[3] * 3;
    when 'fours' then return c[4] * 4;
    when 'fives' then return c[5] * 5;
    when 'sixes' then return c[6] * 6;
    when 'onePair' then return coalesce(p[1], 0) * 2;
    when 'twoPairs' then return case when cardinality(p) >= 2 then (p[1] + p[2]) * 2 else 0 end;
    when 'threePairs' then return case when cardinality(p) = 3 then s else 0 end;
    when 'threeKind' then return coalesce(k3[1], 0) * 3;
    when 'fourKind' then return k4 * 4;
    when 'fiveKind' then return k5 * 5;
    when 'smallStraight' then return case when 0 < all(c[1:5]) then 15 else 0 end;
    when 'largeStraight' then return case when 0 < all(c[2:6]) then 20 else 0 end;
    when 'fullStraight' then return case when 0 < all(c) then 21 else 0 end;
    when 'fullHouse' then
      if cardinality(k3) = 0 or cardinality(p) < 2 then return 0; end if;
      o := case when p[1] = k3[1] then p[2] else p[1] end;
      return k3[1] * 3 + o * 2;
    when 'villa' then return case when cardinality(k3) = 2 then s else 0 end;
    when 'tower' then return case when k4 > 0 and cardinality(p) = 2 then s else 0 end;
    when 'chance' then return s;
    when 'kniffel' then return case when k6 > 0 then 100 else 0 end;
    else raise exception 'Unbekannte Kategorie: %', cat;
  end case;
end $$;

create or replace function public.kniffel_points(r jsonb, d int[], cat text, joker boolean) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' then kniffel6_score(d, cat) else kniffel_score(d, cat, joker) end
$$;

create or replace function public.kniffel_sum(r jsonb, scores jsonb, bonus int) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' then
      up + low + coalesce(bonus, 0) + case when up >= 84 then 100 else 0 end
    else kniffel_total(scores, bonus) end
  from (select coalesce(sum(value::text::int) filter (where key in ('ones','twos','threes','fours','fives','sixes')), 0)::int up,
               coalesce(sum(value::text::int) filter (where key not in ('ones','twos','threes','fours','fives','sixes')), 0)::int low
        from jsonb_each(scores)) t
$$;

-- ───────────── Spielzüge: gleiche Logik, Würfelzahl und Felder je nach Partie ─────────────
alter table public.games add column if not exists guests jsonb;
alter table public.games add column if not exists guest_won boolean not null default false;
alter table public.games drop constraint if exists games_mode_check;
alter table public.games add constraint games_mode_check check (mode in ('duel', 'solo', 'async', 'paper'));

create or replace function public.set_held(p_game uuid, p_held boolean[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  update games set held = p_held, updated_at = now()
    where id = p_game and status = 'playing' and current_player = auth.uid() and roll_no between 1 and 2
      and cardinality(p_held) = kniffel_dice(rules);
  if not found and coalesce(cardinality(p_held), 0) not in (5, 6) then raise exception 'Ungültig'; end if;
end $$;

create or replace function public.roll_dice(p_game uuid, p_held boolean[] default null) returns games
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; h boolean[]; nd int[] := '{}'; i int;
begin
  select * into gr from games where id = p_game for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  if gr.current_player is distinct from me then raise exception 'Du bist nicht dran'; end if;
  if gr.roll_no >= 3 then raise exception 'Keine Würfe mehr – trag was ein'; end if;
  h := case when gr.roll_no = 0 then array_fill(false, array[kniffel_dice(gr.rules)]) else coalesce(p_held, gr.held) end;
  if coalesce(array_length(h, 1), 0) <> kniffel_dice(gr.rules) then raise exception 'Ungültige Auswahl'; end if;
  if gr.roll_no > 0 and true = all(h) then raise exception 'Alle Würfel gehalten'; end if;
  for i in 1..kniffel_dice(gr.rules) loop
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
  if not (p_cat = any(kniffel_cats(gr.rules))) then raise exception 'Unbekannte Kategorie'; end if;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if pr.scores ? p_cat then raise exception 'Feld schon belegt'; end if;

  isk := gr.dice[1] = all(gr.dice) and gr.dice[1] between 1 and 6;
  jk := coalesce((gr.rules->>'joker')::boolean, true) and isk and pr.scores ? 'kniffel';
  pts := kniffel_points(gr.rules, gr.dice, p_cat, jk);
  bon := case when coalesce((gr.rules->>'extraBonus')::boolean, true) and isk
              and (pr.scores->>'kniffel')::int = 50 then 100 else 0 end;
  ns := pr.scores || jsonb_build_object(p_cat, pts);
  update game_players set scores = ns, kniffel_bonus = kniffel_bonus + bon,
    total = kniffel_sum(gr.rules, ns, kniffel_bonus + bon) where game_id = p_game and user_id = me;

  select coalesce(sum(cardinality(kniffel_cats(gr.rules)) - (select count(*) from jsonb_object_keys(scores))), 0) into open_left
    from game_players where game_id = p_game;

  if open_left = 0 then
    select user_id, total into top_uid, top_total from game_players where game_id = p_game and not forfeited order by total desc limit 1;
    select total into second_total from game_players where game_id = p_game and not forfeited order by total desc offset 1 limit 1;
    update games set status = 'finished', finished_at = now(), updated_at = now(), current_player = null,
      roll_no = 0, held = array_fill(false, array[kniffel_dice(gr.rules)]),
      winner = case when second_total is not null and second_total = top_total then null else top_uid end,
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game;
    perform award_game(p_game);
    select * into gr from games where id = p_game;
  else
    select user_id into nxt from game_players where game_id = p_game and user_id <> me and not forfeited
      order by case when seat > pr.seat then seat else seat + 100 end limit 1;
    update games set current_player = coalesce(nxt, me), roll_no = 0, held = array_fill(false, array[kniffel_dice(gr.rules)]), updated_at = now(),
      round = (select min((select count(*) from jsonb_object_keys(scores)))::int + 1 from game_players where game_id = p_game),
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game returning * into gr;
  end if;
  return gr;
end $$;

create or replace function public.async_roll(p_game uuid, p_held boolean[] default null) returns game_players
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; h boolean[]; nd int[] := '{}'; i int; filled int;
begin
  select * into gr from games where id = p_game;
  if not found or gr.mode <> 'async' then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  select count(*) into filled from jsonb_object_keys(pr.scores);
  if filled >= cardinality(kniffel_cats(gr.rules)) then raise exception 'Du bist schon fertig'; end if;
  if pr.roll_no >= 3 then raise exception 'Keine Würfe mehr – trag was ein'; end if;
  h := case when pr.roll_no = 0 then array_fill(false, array[kniffel_dice(gr.rules)]) else coalesce(p_held, pr.held) end;
  if coalesce(array_length(h, 1), 0) <> kniffel_dice(gr.rules) then raise exception 'Ungültige Auswahl'; end if;
  if pr.roll_no > 0 and true = all(h) then raise exception 'Alle Würfel gehalten'; end if;
  for i in 1..kniffel_dice(gr.rules) loop nd[i] := case when h[i] then pr.dice[i] else 1 + floor(random() * 6)::int end; end loop;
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
  if not (p_cat = any(kniffel_cats(gr.rules))) then raise exception 'Unbekannte Kategorie'; end if;
  if pr.scores ? p_cat then raise exception 'Feld schon belegt'; end if;
  isk := pr.dice[1] = all(pr.dice) and pr.dice[1] between 1 and 6;
  jk := coalesce((gr.rules->>'joker')::boolean, true) and isk and pr.scores ? 'kniffel';
  pts := kniffel_points(gr.rules, pr.dice, p_cat, jk);
  bon := case when coalesce((gr.rules->>'extraBonus')::boolean, true) and isk and (pr.scores->>'kniffel')::int = 50 then 100 else 0 end;
  ns := pr.scores || jsonb_build_object(p_cat, pts);
  update game_players set scores = ns, kniffel_bonus = kniffel_bonus + bon, total = kniffel_sum(gr.rules, ns, kniffel_bonus + bon),
    roll_no = 0, held = array_fill(false, array[kniffel_dice(gr.rules)]) where game_id = p_game and user_id = me returning * into pr;
  select coalesce(sum(cardinality(kniffel_cats(gr.rules)) - (select count(*) from jsonb_object_keys(scores))), 0) into open_left from game_players where game_id = p_game;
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
      last_move = jsonb_build_object('type', case when (select count(*) from jsonb_object_keys(ns)) = cardinality(kniffel_cats(gr.rules)) then 'async_done' else 'async_score' end, 'by', me)
      where id = p_game;
  end if;
  return pr;
end $$;

create or replace function public.forfeit_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; left_n int; last_uid uuid; nxt uuid; progress int;
begin
  select * into gr from games where id = p_game for update;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if not found or pr.user_id is null then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status in ('finished', 'aborted') then return; end if;
  if gr.mode = 'paper' then raise exception 'Zettel bitte bestätigen oder ablehnen'; end if;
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
    scores = scores || (select coalesce(jsonb_object_agg(c, 0), '{}'::jsonb) from unnest(kniffel_cats(gr.rules)) c where not (scores ? c))
    where game_id = p_game and user_id = me;
  select count(*) into left_n from game_players where game_id = p_game and not forfeited;
  if left_n <= 1 then
    select user_id into last_uid from game_players where game_id = p_game and not forfeited limit 1;
    update games set status = 'finished', winner = last_uid, current_player = null, updated_at = now(), finished_at = now(),
      last_move = jsonb_build_object('type', 'forfeit', 'by', me) where id = p_game;
    if last_uid is not null then
      select count(*) into progress from game_players p, jsonb_object_keys(p.scores) where p.game_id = p_game and p.user_id = last_uid;
      if (case when gr.mode = 'async' then progress + 1 else gr.round end) >= cardinality(kniffel_cats(gr.rules)) / 2 then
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
    update games set current_player = nxt, roll_no = 0, held = array_fill(false, array[kniffel_dice(gr.rules)]) where id = p_game;
  end if;
  update games set updated_at = now(), last_move = jsonb_build_object('type', 'forfeit', 'by', me) where id = p_game;
  -- Alle Verbliebenen schon fertig (unabhängig)? Dann auswerten
  if not exists (select 1 from game_players where game_id = p_game and not forfeited
                 and (select count(*) from jsonb_object_keys(scores)) < cardinality(kniffel_cats(gr.rules))) then
    update games set status = 'finished', finished_at = now(), current_player = null,
      winner = (select case when count(*) filter (where total = mx) > 1 then null else (array_agg(user_id order by total desc))[1] end
                from (select user_id, total, max(total) over () mx from game_players where game_id = p_game and not forfeited) t)
      where id = p_game;
    perform award_game(p_game);
  end if;
end $$;

create or replace function public.start_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games;
begin
  select * into gr from games where id = p_game for update;
  if not found or gr.created_by <> me then raise exception 'Nur der Ersteller kann starten'; end if;
  if gr.mode = 'paper' then raise exception 'Zettel kann man nicht starten'; end if;
  if gr.status <> 'waiting' then return; end if;
  if (select count(*) from game_players where game_id = p_game) < 2 then raise exception 'Mindestens 2 Spieler'; end if;
  update games set status = 'playing', updated_at = now(),
    current_player = case when gr.mode = 'async' then null else (select user_id from game_players where game_id = p_game order by random() limit 1) end,
    last_move = jsonb_build_object('type', 'start', 'by', me)
    where id = p_game;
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
  if gr.mode = 'paper' or gr.guests is not null then raise exception 'Zettel: einfach einen neuen anfangen'; end if;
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

create or replace function public.award_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare gr games; p record; c int; x int; kn int; np int;
begin
  select * into gr from games where id = p_game;
  select count(*) into np from game_players where game_id = p_game;
  for p in select * from game_players where game_id = p_game and reward is null loop
    kn := case when (p.scores->>'kniffel')::int > 0 then 1 else 0 end + p.kniffel_bonus / 100;
    if gr.mode = 'solo' then
      c := p.total / 10 + kn * 20;
      x := p.total / 2;
    else
      c := 25 + p.total / 10 + kn * 20 + case when gr.winner = p.user_id then 50 + 20 * (np - 2) when gr.winner is null and not gr.guest_won then 20 else 0 end;
      x := p.total + case when gr.winner = p.user_id then 150 else 50 end;
    end if;
    update game_players set reward = grant_reward(p.user_id, c, x, 'game',
      jsonb_build_object('game', p_game, 'total', p.total, 'kniffel', kn, 'win', gr.winner = p.user_id))
      where game_id = p_game and user_id = p.user_id;
  end loop;
end $$;

create or replace function public.player_stats(p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := coalesce(p_user, auth.uid()); res jsonb;
begin
  if u is null then raise exception 'Nicht eingeloggt'; end if;
  with alle as (
    select g.id, g.mode, g.winner, g.finished_at, g.guest_won, g.rules->>'variant' = 'six' as is6, p.total, p.scores, p.kniffel_bonus,
      (select o.user_id from game_players o where o.game_id = g.id and o.user_id <> u order by o.total desc limit 1) opp,
      (select max(o.total) from game_players o where o.game_id = g.id and o.user_id <> u) opp_total,
      (select count(*) from game_players o where o.game_id = g.id) np
    from games g join game_players p on p.game_id = g.id and p.user_id = u
    where g.status = 'finished'
  ), fin as (  -- Kniffel-Statistik = klassisch; der 6er-Kniffel hat andere Punkte und steht extra
    select * from alle where is6 is not true
  ), six as (
    select * from alle where is6
  ), my_rolls as (
    select * from rolls where user_id = u and cardinality(dice) = 5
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
    'six', (select jsonb_build_object('games', count(*), 'duels', count(*) filter (where mode <> 'solo'),
        'wins', count(*) filter (where mode <> 'solo' and winner = u), 'best', max(total), 'avg', round(avg(total), 1),
        'kniffels', count(*) filter (where (scores->>'kniffel')::int > 0)) from six),
    'games', (select count(*) from fin),
    'duels', (select count(*) from fin where mode <> 'solo'),
    'wins', (select count(*) from fin where mode <> 'solo' and winner = u),
    'losses', (select count(*) from fin where mode <> 'solo' and (guest_won or winner <> u)),
    'draws', (select count(*) from fin where mode <> 'solo' and winner is null and not guest_won),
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
          'result', case when mode = 'solo' then 'solo' when winner = u then 'win' when winner is null and not guest_won then 'draw' else 'loss' end) h
        from fin order by finished_at desc limit 40) x),
    'opponents', (select coalesce(jsonb_agg(o order by (o->>'games')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('id', o.user_id, 'name', (select display_name from profiles where id = o.user_id),
          'games', count(*), 'wins', count(*) filter (where f.winner = u),
          'losses', count(*) filter (where f.winner = o.user_id), 'best', max(f.total)) o
        from alle f join game_players o on o.game_id = f.id and o.user_id <> u
        where f.mode <> 'solo' group by o.user_id) y)
  ) into res;
  return res;
end $$;

-- ───────────── Zettel ─────────────
-- Gewürfelt wird am Tisch, eingetragen auf einem Handy. Der Server prüft jedes Feld und rechnet selbst.
-- Mit zwei oder mehr Accounts zählt der Zettel, sobald ein anderer Mitspieler ihn bestätigt.
-- Nur mit Gästen: zählt für die eigene Statistik, aber ohne Coins/XP (kein Farming).

-- Welche Punktzahlen sind in einem Feld überhaupt möglich?
create table if not exists public.kniffel_values (variant text, cat text, pts int, primary key (variant, cat, pts));
alter table public.kniffel_values enable row level security;
revoke all on public.kniffel_values from anon, authenticated;
insert into public.kniffel_values
  select distinct 'classic', c, kniffel_score(array[a,b,d,e,f], c, false)
    from generate_series(1,6) a, generate_series(a,6) b, generate_series(b,6) d, generate_series(d,6) e, generate_series(e,6) f, unnest(kniffel_categories()) c
  on conflict do nothing;
insert into public.kniffel_values
  select distinct 'six', c, kniffel6_score(array[a,b,d,e,f,g], c)
    from generate_series(1,6) a, generate_series(a,6) b, generate_series(b,6) d, generate_series(d,6) e, generate_series(e,6) f, generate_series(f,6) g,
      unnest(kniffel_cats('{"variant":"six"}')) c
  on conflict do nothing;

-- Streichen geht überall
insert into public.kniffel_values
  select 'classic', c, 0 from unnest(kniffel_categories()) c union all select 'six', c, 0 from unnest(kniffel_cats('{"variant":"six"}')) c
  on conflict do nothing;

-- Punkte eines Spielers prüfen und zusammenzählen
create or replace function public.paper_total(r jsonb, p jsonb) returns int
language plpgsql stable set search_path = public as $$
declare v text := coalesce(r->>'variant', 'classic'); s jsonb := p->'scores'; b int := coalesce((p->>'bonus')::int, 0); c text;
begin
  if jsonb_typeof(s) is distinct from 'object' or (select count(*) from jsonb_object_keys(s)) <> cardinality(kniffel_cats(r)) then
    raise exception 'Zettel ist noch nicht voll'; end if;
  foreach c in array kniffel_cats(r) loop
    if jsonb_typeof(s->c) is distinct from 'number' or not exists (select 1 from kniffel_values where variant = v and cat = c and pts::numeric = (s->>c)::numeric) then
      raise exception 'Unmögliche Punktzahl im Feld %', c; end if;
  end loop;
  if b <> 0 and (b < 0 or b % 100 <> 0 or b > 1200 or not coalesce((r->>'extraBonus')::boolean, false) or (s->>'kniffel')::int <> 50) then
    raise exception 'Extra-Bonus passt nicht'; end if;
  return kniffel_sum(r, s, b);
end $$;

-- Wertung: Belohnung für alle Accounts, höchstens 5 belohnte Zettel pro Tag und Spieler
create or replace function public.paper_count(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update game_players gp set reward = jsonb_build_object('coins', 0, 'xp', 0, 'note', 'schon 5 Zettel heute')
    where game_id = p_game and (select count(*) from game_players o join games g on g.id = o.game_id
      where o.user_id = gp.user_id and g.mode = 'paper' and g.status = 'finished' and g.id <> p_game
        and g.finished_at > now() - interval '24 hours' and (o.reward->>'xp')::int > 0) >= 5;
  update games set status = 'finished', finished_at = now(), updated_at = now() where id = p_game;
  perform award_game(p_game);
end $$;

-- p_players: [{ "user": uuid|null, "name": text, "scores": {…}, "bonus": 0 }, …]; p_id kommt vom Handy (Doppelt-Senden ist harmlos)
create or replace function public.paper_submit(p_id uuid, p_rules jsonb, p_players jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r jsonb := kniffel_rules(p_rules); n int; na int; p jsonb; i int := 0; t int; u uuid;
        g jsonb := '[]'; best int; best_n int; w uuid; gw boolean;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if p_id is null or jsonb_typeof(p_players) is distinct from 'array' then raise exception 'Ungültig'; end if;
  if exists (select 1 from games where id = p_id) then
    if exists (select 1 from games where id = p_id and created_by = me and (mode = 'paper' or guests is not null)) then return p_id; end if;
    raise exception 'Ungültig';
  end if;
  n := jsonb_array_length(p_players);
  if n not between 1 and 8 then raise exception '1 bis 8 Spieler'; end if;
  select count(*) into na from jsonb_array_elements(p_players) x where x->>'user' is not null;
  if na > 6 then raise exception 'Höchstens 6 Accounts'; end if;
  if (select count(distinct x->>'user') from jsonb_array_elements(p_players) x) <> na then raise exception 'Spieler doppelt'; end if;
  if not exists (select 1 from jsonb_array_elements(p_players) x where x->>'user' = me::text) then raise exception 'Du musst selbst mitspielen'; end if;
  if (select count(*) from profiles where not is_bot and id in (select (x->>'user')::uuid from jsonb_array_elements(p_players) x)) <> na then
    raise exception 'Spieler nicht gefunden'; end if;
  if (select count(*) from games where created_by = me and mode = 'paper' and status = 'waiting') >= 10 then
    raise exception 'Erst alte Zettel bestätigen lassen'; end if;
  insert into games(id, mode, status, rules, created_by, max_players, round)
    values (p_id, case when na > 1 then 'paper' else 'solo' end, 'waiting', r, me, greatest(2, na), cardinality(kniffel_cats(r)));
  for p in select * from jsonb_array_elements(p_players) loop
    t := paper_total(r, p); u := (p->>'user')::uuid;
    if u is null then
      g := g || jsonb_build_object('name', left(coalesce(nullif(trim(p->>'name'), ''), 'Gast'), 14), 'total', t, 'scores', p->'scores', 'bonus', coalesce((p->>'bonus')::int, 0));
    else
      insert into game_players(game_id, user_id, seat, scores, kniffel_bonus, total) values (p_id, u, i, p->'scores', coalesce((p->>'bonus')::int, 0), t);
    end if;
    i := i + 1;
  end loop;
  -- Sieger über alle, auch Gäste
  select max(total) into best from (select total from game_players where game_id = p_id union all select (x->>'total')::int from jsonb_array_elements(g) x) a;
  select count(*) into best_n from (select total from game_players where game_id = p_id union all select (x->>'total')::int from jsonb_array_elements(g) x) a where total = best;
  select user_id into w from game_players where game_id = p_id and total = best limit 1;
  gw := w is null; -- niemand mit Account hat die Bestmarke
  update games set guests = g, guest_won = gw, winner = case when best_n = 1 then w end where id = p_id;
  if na > 1 then return p_id; end if;
  update game_players set reward = '{"coins":0,"xp":0,"note":"nur mit Gästen gespielt"}' where game_id = p_id;
  update games set status = 'finished', finished_at = now() where id = p_id;
  return p_id;
end $$;

-- Mitspieler bestätigt (zählt) oder lehnt ab (verworfen); der Schreiber kann nur zurückziehen
create or replace function public.paper_answer(p_game uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games;
begin
  select * into gr from games where id = p_game and mode = 'paper' for update;
  if not found or not exists (select 1 from game_players where game_id = p_game and user_id = me) then raise exception 'Zettel nicht gefunden'; end if;
  if gr.status <> 'waiting' then return; end if;
  if p_ok is not true then
    update games set status = 'aborted', finished_at = now(), updated_at = now() where id = p_game;
    return;
  end if;
  if gr.created_by = me then raise exception 'Bestätigen muss ein Mitspieler'; end if;
  perform paper_count(p_game);
end $$;

do $$ declare f text; begin
  foreach f in array array['paper_total(jsonb,jsonb)','paper_count(uuid)','award_game(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['paper_submit(uuid,jsonb,jsonb)','paper_answer(uuid,boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
