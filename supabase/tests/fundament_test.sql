-- Tests: Fundament 2.0 (Registry, Not-Aus, Zug-Protokoll, Bots, Statistik) + Balancing Bot gegen Bot
\set QUIET on
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'e1@k.test', '{"username":"fund_e1"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'e2@k.test', '{"username":"fund_e2"}');
update profiles set coins = 1000 where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');
update profiles set is_admin = true where id = '00000000-0000-0000-0000-0000000000e2';
create table if not exists public.t_f (k text primary key, v text);
grant all on public.t_f to authenticated;

-- Registry + Bots vorhanden
select t_assert((select count(*) from match_games where enabled) = 5, 'fünf Spiele in der Registry');
select t_assert((select count(*) from profiles where is_bot) = 5, 'fünf Bots');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
select t_expect_error($$select * from match_moves$$, 'permission denied');
select t_expect_error($$select match_game_enable('ships', false)$$, 'Nur für Admins');
select t_expect_error($$select match_admin_abort(gen_random_uuid())$$, 'Nur für Admins');
select t_assert((select count(*) from profiles where username like '%.bot' and is_bot) = 5, 'Bots als Profile sichtbar');

-- Einsatz-Partie per Code, dann Not-Aus durch Admin → Einsatz zurück
insert into t_f values ('a', match_create('maumau', 'live', '{}', null, 2, 100));
select t_assert((select coins from profiles where id = auth.uid()) = 900, 'Einsatz abgezogen');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false);
select t_assert(jsonb_array_length(match_admin_list()) >= 1, 'Admin sieht laufende Partien');
select match_game_enable('maumau', false);
select t_assert((select coins from profiles where id = '00000000-0000-0000-0000-0000000000e1') = 1000, 'Not-Aus: Einsatz zurück');

-- Spielesaal-Designs: nur Gekauftes ausrüsten (als e2)
update profiles set gear = '{"cards":"classic","deckel":"classic"}' where id = auth.uid();
select t_expect_error($$update profiles set gear = '{"cards":"gold"}' where id = auth.uid()$$, 'nicht freigeschaltet');
select t_expect_error($$update profiles set gear = '{"felt":"gruen"}' where id = auth.uid()$$, 'nicht freigeschaltet');
update profiles set gear = gear || '{"felt":"classic"}' where id = auth.uid();
select t_expect_error($$update profiles set gear = '{"hack":"x"}' where id = auth.uid()$$, 'Unbekanntes Design');
do $$ begin perform buy_item('deckel:kiez'); end $$;
update profiles set gear = gear || '{"deckel":"kiez"}' where id = auth.uid();
select t_assert((select gear->>'deckel' from profiles where id = auth.uid()) = 'kiez', 'Bierdeckel gekauft + ausgerüstet');
select t_assert((select coins from profiles where id = auth.uid()) = 700, 'Deckel kosten 300');
select t_expect_error($$select match_create('maumau', 'bot')$$, 'abgeschaltet');
select match_game_enable('maumau', true);
reset role;
select t_assert((select status from matches where id = (select v::uuid from t_f where k = 'a')) = 'aborted', 'Partie abgebrochen');
select t_assert(exists (select 1 from match_moves where match_id = (select v::uuid from t_f where k = 'a') and type = 'abort'), 'Abbruch protokolliert');

-- Gegen Bot: Schiffe versenken, Mensch schießt mit der Bot-Logik
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
insert into t_f values ('b', match_create('ships', 'bot', '{}', null, 2, 500));
select t_assert((select vs_bot and stake = 0 and pot = 0 and status = 'playing' from matches where id = (select v::uuid from t_f where k = 'b')), 'Bot-Partie startet ohne Einsatz');
select t_assert((select count(*) from match_players where match_id = (select v::uuid from t_f where k = 'b') and is_bot) = 1, 'ein Bot am Tisch');
select t_assert(match_bot_step((select v::uuid from t_f where k = 'b')) in ('acted', 'wait'), 'Bot-Schritt erlaubt');
select ships_place((select v::uuid from t_f where k = 'b'), t_fleet());
reset role;
do $$
declare g uuid := (select v::uuid from t_f where k = 'b'); human uuid := '00000000-0000-0000-0000-0000000000e1'; m matches; i int := 0;
begin
  perform ships_bot_move(g); -- Bot platziert
  loop
    select * into m from matches where id = g;
    exit when m.status <> 'playing';
    i := i + 1; if i > 400 then raise exception 'Bot-Partie endet nicht'; end if;
    if m.turn = human then perform match_as(human::text); perform ships_shoot(g, ships_bot_cell(g, human));
    else perform ships_bot_move(g); end if;
  end loop;
end $$;
select t_assert((select status from matches where id = (select v::uuid from t_f where k = 'b')) = 'finished', 'Bot-Partie beendet');
select t_assert((select ((reward->>'coins')::int, (reward->>'xp')::int) in ((5, 20), (20, 60)) from match_players
  where match_id = (select v::uuid from t_f where k = 'b') and user_id = '00000000-0000-0000-0000-0000000000e1'), 'gegen Bot: halbe Coins, halbe XP');
select t_assert((select coins from profiles where id = '00000000-0000-0000-0000-0000000000e1') = 1000 + (select (reward->>'coins')::int from match_players where match_id = (select v::uuid from t_f where k = 'b') and user_id = '00000000-0000-0000-0000-0000000000e1'), 'Coins gutgeschrieben');
select t_assert((select count(*) from match_moves where match_id = (select v::uuid from t_f where k = 'b') and type = 'shot') >= 34, 'Schüsse protokolliert');

-- Statistik der Bot-Partie
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
select t_assert((match_stats('ships')->>'played')::int = 1, 'Statistik: 1 Partie');
select t_assert((match_stats('ships')->'byKind'->'bot'->>'played')::int = 1, 'Statistik: als Bot-Partie gezählt');
select t_assert(jsonb_array_length(match_stats('ships')->'detail'->'kpis') = 4, 'Schiffe-Kennzahlen');
select t_assert((match_stats('ships')->'h2h'->0->>'bot')::boolean, 'Gegner ist Bot');
select t_assert(jsonb_array_length(match_leaderboard('ships')) = 0, 'Bot-Partien zählen nicht für die Rangliste');
select t_assert((match_overview()->'ships'->>'played')::int = 1, 'Übersicht');
select t_expect_error($$select match_stats('quartett')$$, 'Unbekanntes Spiel');
-- Aufgeben gegen Bot beendet die Partie ohne Prämie
insert into t_f values ('c', match_create('maumau', 'bot', '{}', null, 3));
select t_assert((select count(*) from match_players where match_id = (select v::uuid from t_f where k = 'c')) = 3, 'zwei Bots');
select match_leave((select v::uuid from t_f where k = 'c'));
reset role;
select t_assert((select status from matches where id = (select v::uuid from t_f where k = 'c')) = 'finished', 'Aufgeben gegen Bots beendet');

-- ───────── Balancing: Bot gegen Bot (alle Plätze Bots) ─────────
create or replace function public.t_sim(p_game text, p_n int, p_players int, p_settings jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare g uuid; i int; k int; m matches; starter uuid; first_turn uuid; st_wins int := 0; moves int := 0; maxmoves int := 0; done int := 0; mv int;
begin
  for i in 1..p_n loop
    perform match_as('00000000-0000-0000-0000-0000000000e1');
    g := match_create(p_game, 'bot', p_settings, null, p_players);
    update match_players set is_bot = true where match_id = g;
    if p_game = 'slf' then update matches set mode = 'async', deadline = null where id = g; end if;
    select turn into first_turn from matches where id = g;
    k := 0; starter := null;
    loop
      select * into m from matches where id = g;
      exit when m.status <> 'playing';
      if starter is null and m.turn is not null then starter := m.turn; end if;
      k := k + 1; if k > 3000 then raise exception '% endet nicht (Partie %)', p_game, i; end if;
      if not (execute_bot(p_game, g)) then
        -- niemand konnte ziehen: Zeitlimit simulieren
        execute format('select %I($1)', p_game || '_timeout') using g;
      end if;
    end loop;
    select count(*) into mv from match_moves where match_id = g and user_id is not null;
    moves := moves + mv; maxmoves := greatest(maxmoves, mv); done := done + 1;
    if starter = any(m.winners) then st_wins := st_wins + 1; end if;
  end loop;
  return jsonb_build_object('game', p_game, 'partien', done, 'spieler', p_players, 'startspieler_siegquote', case when p_game = 'slf' then null else round(st_wins::numeric / done, 2) end,
    'erwartet', round(case when p_game = 'schocken' then (p_players - 1.0) / p_players else 1.0 / p_players end, 2), 'oe_zuege', round(moves::numeric / done), 'max_zuege', maxmoves);
end $$;
create or replace function public.execute_bot(p_game text, p_id uuid) returns boolean
language plpgsql set search_path = public as $$
declare r boolean;
begin execute format('select %I($1)', p_game || '_bot_move') into r using p_id; return r; end $$;

\set QUIET off
select t_sim('ships', 40, 2, '{}') ships;
select t_sim('ships', 25, 2, '{"specials":true}') ships_extras;
select t_sim('ships', 10, 2, '{"specials":true,"salvo":true,"touch":true}') ships_salve;
select t_sim('ships', 8, 4, '{"multi":true,"specials":true}') seeschlacht;
select t_sim('ships', 4, 6, '{"multi":true}') seeschlacht_6;
select t_sim('schocken', 25, 3, '{"halves":1}') schocken;
select t_sim('maumau', 40, 3, '{"rounds":"single"}') maumau;
select t_sim('maumau', 6, 2, '{}') maumau_bis_100;
select t_sim('slf', 6, 3, '{"rounds":3}') slf;
select t_sim('slf', 3, 3, '{"rounds":3,"cats":["Stadt","Aus\"rede","Dinge im Bad","1"]}') slf_eigene;
\set QUIET on
select t_assert((select count(*) from matches where status = 'playing' and vs_bot and id not in (select v::uuid from t_f)) = 0, 'alle Simulationen zu Ende');
select t_assert((select count(*) from match_moves where type = 'deal') > 0 and (select count(*) from match_moves where type = 'roll') > 0
  and (select count(*) from match_moves where type in ('stop', 'submit')) > 0, 'alle Spiele protokollieren');
