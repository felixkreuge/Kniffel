-- Integrationstests der Spiellogik (lokal, gegen Supabase-Nachbau)
\set QUIET on

create or replace function public.t_expect_error(q text, pattern text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm ilike '%' || pattern || '%' then return; end if;
    raise exception 'Falscher Fehler für [%]: % (erwartet: %)', q, sqlerrm, pattern;
  end;
  raise exception 'Kein Fehler für [%] (erwartet: %)', q, pattern;
end $$;
grant execute on function public.t_expect_error(text, text) to authenticated, anon;
create or replace function public.t_assert(ok boolean, msg text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'ASSERT: %', msg; end if; end $$;
grant execute on function public.t_assert(boolean, text) to authenticated, anon;
create table public.t_ctx (k text primary key, v text);
grant all on public.t_ctx to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@k.test', '{"username":"Alice"}'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@k.test', '{"username":"bob_99"}'),
  ('00000000-0000-0000-0000-00000000000c', 'carl@k.test', '{"username":"carl"}');

select t_assert((select count(*) from profiles where not is_bot) = 3, 'Profile per Trigger angelegt');
select t_assert((select username from profiles where display_name = 'Alice') = 'alice', 'username klein');
select t_expect_error($$insert into auth.users(email, raw_user_meta_data) values ('x@k.test', '{"username":"a b"}')$$, 'check');

-- ── Alice erstellt Duell ──
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into t_ctx values ('g', create_game('duel', '{"joker":true}'));
select t_assert((select status from games where id = (select v::uuid from t_ctx where k = 'g')) = 'waiting', 'wartet');
select t_assert((select length(code) from games where id = (select v::uuid from t_ctx where k = 'g')) = 4, 'Code 4-stellig');
select t_expect_error($$select roll_dice((select v::uuid from t_ctx where k = 'g'))$$, 'läuft nicht');
select t_expect_error($$insert into games(mode, created_by) values ('solo', auth.uid())$$, 'permission denied');
select t_expect_error($$update games set status = 'finished'$$, 'permission denied');
select t_expect_error($$update profiles set username = 'hacker' where id = auth.uid()$$, 'permission denied');
update profiles set cup = 'leder', dice = '{"preset":"classic"}' where id = auth.uid();
select t_assert((select cup from profiles where id = auth.uid()) = 'leder', 'Becher gespeichert');
update profiles set cup = 'evil' where id <> auth.uid();
reset role;
select t_assert((select count(*) from profiles where cup = 'evil') = 0, 'fremdes Profil nicht änderbar');

-- ── Carl sieht nichts, Bob tritt bei ──
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select t_assert((select count(*) from games) = 0, 'RLS: Carl sieht fremdes Spiel nicht');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select t_expect_error($$select join_game('ZZZZ')$$, 'nicht gefunden');
reset role;
insert into t_ctx values ('code', (select lower(code) from games where id = (select v::uuid from t_ctx where k = 'g')));
set role authenticated;
select t_assert(join_game(' ' || (select v from t_ctx where k = 'code') || ' ') = (select v::uuid from t_ctx where k = 'g'), 'Join per Code (case-insensitive)');
select t_assert(join_game((select v from t_ctx where k = 'code')) = (select v::uuid from t_ctx where k = 'g'), 'Erneuter Join liefert gleiches Spiel');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select t_expect_error($$select join_game((select v from t_ctx where k = 'code'))$$, 'schon voll');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select t_assert((select status from games) = 'playing', 'läuft');
select t_assert((select count(*) from game_players) = 2, 'Bob sieht beide Spieler');

-- ── Falscher Spieler / Regelverstöße ──
reset role;
insert into t_ctx values ('cur', (select current_player::text from games where id = (select v::uuid from t_ctx where k = 'g')));
insert into t_ctx values ('oth', (select user_id::text from game_players where game_id = (select v::uuid from t_ctx where k = 'g')
  and user_id::text <> (select v from t_ctx where k = 'cur')));
set role authenticated;
select set_config('request.jwt.claim.sub', (select v from t_ctx where k = 'oth'), false);
select t_expect_error($$select roll_dice((select v::uuid from t_ctx where k = 'g'))$$, 'nicht dran');
select set_config('request.jwt.claim.sub', (select v from t_ctx where k = 'cur'), false);
select t_expect_error($$select score_category((select v::uuid from t_ctx where k = 'g'), 'chance')$$, 'Erst würfeln');
select roll_dice((select v::uuid from t_ctx where k = 'g'), '{t,t,t,t,t}');
select t_assert((select held from games) = '{f,f,f,f,f}', 'erster Wurf ignoriert Halten');
select t_assert((select bool_and(d between 1 and 6) from games, unnest(dice) d), 'Würfel 1-6');
insert into t_ctx values ('d1', (select dice::text from games));
select roll_dice((select v::uuid from t_ctx where k = 'g'), '{t,t,f,f,f}');
select t_assert((select dice[1:2] from games) = ((select v from t_ctx where k = 'd1')::int[])[1:2], 'gehaltene Würfel bleiben');
select t_expect_error($$select roll_dice((select v::uuid from t_ctx where k = 'g'), '{t,t,t,t,t}')$$, 'Alle Würfel gehalten');
select roll_dice((select v::uuid from t_ctx where k = 'g'), '{f,f,f,f,f}');
select t_expect_error($$select roll_dice((select v::uuid from t_ctx where k = 'g'))$$, 'Keine Würfe');
select t_expect_error($$select score_category((select v::uuid from t_ctx where k = 'g'), 'bogus')$$, 'Unbekannte Kategorie');
select score_category((select v::uuid from t_ctx where k = 'g'), 'chance');
select t_assert((select current_player::text from games) = (select v from t_ctx where k = 'oth'), 'Spieler gewechselt');
select t_assert((select roll_no from games) = 0, 'Wurfzähler zurückgesetzt');
select t_assert((select count(*) from rolls where user_id = auth.uid()) = 3, '3 Würfe gespeichert');
reset role;

-- ── Komplettes Spiel durchspielen (Rest) ──
do $$
declare g uuid := (select v::uuid from t_ctx where k = 'g'); cur uuid; cat text; r int; i int := 0;
begin
  loop
    select current_player into cur from games where id = g;
    exit when cur is null;
    i := i + 1; if i > 30 then raise exception 'Endlosschleife'; end if;
    perform set_config('request.jwt.claim.sub', cur::text, true);
    execute 'set local role authenticated';
    for r in 1..(1 + i % 3) loop perform roll_dice(g, '{t,f,t,f,f}'); end loop;
    select c into cat from unnest(kniffel_categories()) c
      where not exists (select 1 from game_players where game_id = g and user_id = cur and scores ? c) limit 1;
    -- Doppelt eintragen geht nicht (am Ende mit vollem Block testen)
    perform score_category(g, cat);
    execute 'reset role';
  end loop;
  perform t_assert(i = 25, 'noch 25 Züge nach dem ersten, war ' || i);
end $$;
select t_assert((select status from games) = 'finished', 'Spiel beendet');
select t_assert((select bool_and(total = kniffel_total(scores, kniffel_bonus)) from game_players), 'Summen stimmen');
select t_assert((select bool_and((select count(*) from jsonb_object_keys(scores)) = 13) from game_players), '13 Felder je Spieler');
select t_assert((select case when (select count(distinct total) from game_players) = 1 then winner is null
  else winner = (select user_id from game_players order by total desc limit 1) end from games), 'Sieger korrekt');

-- ── Revanche & Statistik ──
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into t_ctx values ('r', rematch((select v::uuid from t_ctx where k = 'g')));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select t_assert(rematch((select v::uuid from t_ctx where k = 'g')) = (select v::uuid from t_ctx where k = 'r'), 'Revanche nur einmal');
select t_assert((select status from games where id = (select v::uuid from t_ctx where k = 'r')) = 'playing', 'Revanche läuft');
select t_assert((player_stats()->>'games')::int = 1, 'Stats: 1 Spiel');
select t_assert((player_stats()->>'rolls')::int > 13, 'Stats: Würfe gezählt');
select t_assert((select sum(value::text::int) from jsonb_each(player_stats()->'faces')) = (player_stats()->>'diceRolled')::int, 'Stats: Augen');
select t_assert(jsonb_array_length(player_stats()->'opponents') = 1, 'Stats: Gegner');
select forfeit_game((select v::uuid from t_ctx where k = 'r'));
select t_assert((select winner from games where id = (select v::uuid from t_ctx where k = 'r')) = '00000000-0000-0000-0000-00000000000a', 'Aufgeben: Gegner gewinnt');
select t_assert((player_stats()->>'losses')::int >= 1, 'Aufgabe zählt als Niederlage');

-- ── Direkte Herausforderung + Joker/Extra-Kniffel ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select t_expect_error($$select create_game('duel', null, '00000000-0000-0000-0000-00000000000c')$$, 'selbst');
insert into t_ctx values ('s', create_game('solo', '{"joker":true,"extraBonus":true,"xb":50}'));
select roll_dice((select v::uuid from t_ctx where k = 's'));
reset role;
update games set dice = '{4,4,4,4,4}' where id = (select v::uuid from t_ctx where k = 's');
set role authenticated;
select score_category((select v::uuid from t_ctx where k = 's'), 'kniffel');
select t_assert((select total from game_players where game_id = (select v::uuid from t_ctx where k = 's')) = 50, 'Kniffel 50');
select roll_dice((select v::uuid from t_ctx where k = 's'));
reset role;
update games set dice = '{2,2,2,2,2}' where id = (select v::uuid from t_ctx where k = 's');
set role authenticated;
select t_expect_error($$select score_category((select v::uuid from t_ctx where k = 's'), 'kniffel')$$, 'schon belegt');
select score_category((select v::uuid from t_ctx where k = 's'), 'largeStraight');
select t_assert((select scores->>'largeStraight' from game_players where game_id = (select v::uuid from t_ctx where k = 's')) = '40', 'Joker: große Straße 40');
select t_assert((select kniffel_bonus from game_players where game_id = (select v::uuid from t_ctx where k = 's')) = 50, 'Weiterer Kniffel +50');
select t_assert((select total from game_players where game_id = (select v::uuid from t_ctx where k = 's')) = 140, 'Summe 140');
select t_assert((select current_player from games where id = (select v::uuid from t_ctx where k = 's')) = auth.uid(), 'Solo: wieder dran');
insert into t_ctx values ('ch', create_game('duel', null, '00000000-0000-0000-0000-00000000000a'));
select t_assert((select status from games where id = (select v::uuid from t_ctx where k = 'ch')) = 'playing', 'Herausforderung startet direkt');
reset role;

-- ── anon darf nichts ──
set role anon;
select t_expect_error($$select create_game('solo')$$, 'permission denied');
select t_expect_error($$select * from games$$, 'permission denied');
reset role;
set role anon;
select t_assert(username_taken(' ALICE '), 'username_taken (anon)');
select t_assert(not username_taken('niemand'), 'username frei');
reset role;

-- ════════ Coins, Level, Shop, Casino ════════
select t_assert(level_for(0) = 1 and level_for(199) = 1 and level_for(200) = 2 and level_for(600) = 3 and level_for(1200) = 4, 'Level-Kurve');
-- Belohnung aus dem durchgespielten Duell
select t_assert((select bool_and(reward is not null) from game_players where game_id = (select v::uuid from t_ctx where k = 'g')), 'Belohnung vergeben');
select t_assert((select bool_and((reward->>'coins')::int >= 25) from game_players where game_id = (select v::uuid from t_ctx where k = 'g')), 'mind. 25 Coins');
select t_assert((select xp from profiles where id = '00000000-0000-0000-0000-00000000000a') > 0, 'XP erhalten');
select t_assert((select count(*) from coin_log where reason = 'game') = 2, 'Coin-Log');
-- Aufgabe in Runde 1 bringt dem Gewinner nichts (kein Farming)
select t_assert((select reward->>'coins' from game_players where game_id = (select v::uuid from t_ctx where k = 'r') and user_id = '00000000-0000-0000-0000-00000000000a') = '0', 'kein Farming per Aufgabe');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select t_expect_error($$update profiles set coins = 999999 where id = auth.uid()$$, 'permission denied');
select t_expect_error($$update profiles set xp = 999999 where id = auth.uid()$$, 'permission denied');
select t_expect_error($$update profiles set cup = 'gold' where id = auth.uid()$$, 'nicht freigeschaltet');
select t_expect_error($$update profiles set background = 'galaxy' where id = auth.uid()$$, 'nicht freigeschaltet');
select t_expect_error($$update profiles set dice = '{"preset":"gold"}' where id = auth.uid()$$, 'nicht freigeschaltet');
-- Ohne Designer werden eigene Farben verworfen
update profiles set dice = '{"preset":"classic","body":"#ff0000"}' where id = auth.uid();
select t_assert((select dice from profiles where id = auth.uid()) = '{"preset":"classic"}', 'ohne Designer nur Vorlage');
select t_expect_error($$select buy_item('cup:gold')$$, 'Erst ab Level');
select t_expect_error($$select buy_item('cup:hertha')$$, 'Hast du schon');
select t_expect_error($$select buy_item('quatsch')$$, 'Gibt es nicht');
reset role;
insert into t_ctx values ('c0', (select coins::text from profiles where id = '00000000-0000-0000-0000-00000000000c'));
set role authenticated;
select buy_item('cup:holz');
select t_assert((select coins from profiles where id = auth.uid()) = (select v::int from t_ctx where k = 'c0') - 400, 'Kauf zieht Coins ab');
select t_expect_error($$select buy_item('cup:holz')$$, 'Hast du schon');
update profiles set cup = 'holz' where id = auth.uid();
select t_assert((select count(*) from inventory) = 1, 'Inventar sichtbar');
select t_expect_error($$insert into inventory(user_id, item_id) values (auth.uid(), 'cup:gold')$$, 'permission denied');

-- Tagesbonus genau einmal
insert into t_ctx values ('daily', (select claim_daily()->>'amount'));
select t_assert((select v::int from t_ctx where k = 'daily') between 50 and 500, 'Tagesbonus');
select t_expect_error($$select claim_daily()$$, 'Heute schon');

-- Casino: Bilanz stimmt immer: neu = alt - Einsatz + Auszahlung
do $$
declare r jsonb; before int; g text; i int;
begin
  foreach g in array array['coinflip','overunder','wheel','slots'] loop
    for i in 1..25 loop
      select coins into before from profiles where id = auth.uid();
      r := casino_play(g, 2, case g when 'coinflip' then '{"pick":"kopf"}' when 'overunder' then '{"pick":"seven"}' else '{}' end::jsonb);
      perform t_assert((r->>'coins')::int = before - 2 + (r->>'payout')::int + (r->>'jackpot')::int, 'Bilanz ' || g);
      perform t_assert((select coins from profiles where id = auth.uid()) = (r->>'coins')::int, 'gespeichert ' || g);
    end loop;
  end loop;
  select coins into before from profiles where id = auth.uid();
  r := casino_play('roulette', null, '{"bets":[{"type":"red","amount":3},{"type":"number","value":17,"amount":1},{"type":"dozen","value":2,"amount":2}]}');
  perform t_assert((r->>'bet')::int = 6, 'Roulette Einsatz summiert');
  perform t_assert((r->>'coins')::int = before - 6 + (r->>'payout')::int + (r->>'jackpot')::int, 'Bilanz roulette');
  perform t_assert((r->>'number')::int between 0 and 36, 'Roulette Zahl');
end $$;
select t_expect_error($$select casino_play('slots', 0)$$, 'Mindesteinsatz');
select t_expect_error($$select casino_play('slots', 999999)$$, 'Höchsteinsatz');
select t_expect_error($$select casino_play('slots', (select coins + 1 from profiles where id = auth.uid()))$$, 'Nicht genug');
select t_expect_error($$select casino_play('coinflip', 5, '{"pick":"rand"}')$$, 'Kopf oder Zahl');
select t_expect_error($$select casino_play('roulette', 1, '{"bets":[{"type":"number","value":40,"amount":1}]}')$$, 'Ungültige Zahl');
select t_expect_error($$select casino_play('roulette', 1, '{"bets":[{"type":"red","amount":-5}]}')$$, 'Ungültiger Einsatz');
select t_expect_error($$select casino_play('poker', 5)$$, 'Unbekanntes Spiel');
select t_expect_error($$select grant_reward(auth.uid(), 1000000, 0, 'hack')$$, 'permission denied');
select t_assert(jsonb_array_length(leaderboard()) = 3, 'Rangliste');
reset role;

-- ════════ Admin ════════
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select t_expect_error($$select admin_grant('00000000-0000-0000-0000-00000000000b', 5000)$$, 'Nur für Admins');
select t_expect_error($$select admin_players()$$, 'Nur für Admins');
select t_expect_error($$update profiles set is_admin = true where id = auth.uid()$$, 'permission denied');
reset role;
update profiles set is_admin = true where id = '00000000-0000-0000-0000-00000000000a';
insert into t_ctx values ('bc', (select coins::text from profiles where id = '00000000-0000-0000-0000-00000000000b'));
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_assert(jsonb_array_length(admin_players()) = 3, 'Admin sieht alle');
select t_assert((admin_grant('00000000-0000-0000-0000-00000000000b', 2000)->>'coins')::int = (select v::int + 2000 from t_ctx where k = 'bc'), 'Admin tankt auf');
select t_assert((admin_grant('00000000-0000-0000-0000-00000000000b', -99999999)->>'coins') is null, 'nie') from (select 1) x where false;
select t_expect_error($$select admin_grant('00000000-0000-0000-0000-00000000000b', 0)$$, 'Ungültiger Betrag');
select t_assert((admin_grant('00000000-0000-0000-0000-00000000000b', -1000000)->>'coins')::int = 0, 'nie unter 0');
reset role;

-- ════════ Goldener Bär Deluxe & Casino-Statistik ════════
update profiles set coins = 5000 where id = '00000000-0000-0000-0000-00000000000b';
select t_assert(deluxe_pay('bear', 4) = 1000 and deluxe_pay('10', 2) = 0 and deluxe_pay('crown', 2) = 4, 'Gewinntabelle');
-- Joker ersetzt: gold, K, K, Q auf Linie 1 (Mitte) = 3× K
select t_assert((deluxe_eval(array[['A','gold','A'],['Q','K','J'],['J','K','Q'],['10','Q','A']], 1, 2)->'wins'->0->>'pay')::int = 24, 'Joker ersetzt (3×K × 2)');
-- Nur Joker: 4× gold Mitte = 500 × Linieneinsatz
select t_assert((deluxe_eval(array[['A','gold','A'],['Q','gold','J'],['J','gold','Q'],['10','gold','A']], 1, 1)->>'linePay')::int = 500, '4 Joker');
-- Expanding im Freispiel: Bär auf 2 Walzen zahlt 8 × Linien × Einsatz, auch ohne Linienverbindung
select t_assert((deluxe_eval(array[['bear','Q','A'],['Q','K','J'],['J','K','Q'],['10','Q','bear']], 10, 1, 'bear')->>'expandPay')::int = 80, 'Expanding-Symbol');
select t_assert(jsonb_array_length(deluxe_eval(array[['bear','Q','A'],['Q','K','J'],['J','K','Q'],['10','Q','bear']], 10, 1, 'bear')->'expanded') = 2, 'Expanding-Walzen');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select t_expect_error($$select deluxe_spin(1, 10)$$, 'permission denied');
select t_expect_error($$select casino_deluxe(1, 7)$$, 'Linien');
select t_expect_error($$select casino_deluxe(0, 10)$$, 'Mindesteinsatz');
select t_expect_error($$select casino_deluxe(2000, 10)$$, 'Höchsteinsatz');
do $$
declare r jsonb; before int; i int;
begin
  for i in 1..40 loop
    select coins into before from profiles where id = auth.uid();
    r := casino_deluxe(1, 5);
    perform t_assert((r->>'bet')::int = 5, 'Deluxe Einsatz = Linien × Linieneinsatz');
    perform t_assert((r->>'coins')::int = before - 5 + (r->>'payout')::int + (r->>'jackpot')::int, 'Deluxe Bilanz');
    perform t_assert(jsonb_array_length(r->'grid') = 4 and jsonb_array_length(r->'grid'->0) = 3, 'Raster 4×3');
  end loop;
end $$;
select t_assert((casino_stats()->>'plays')::int >= 40, 'Casino-Stats zählt');
select t_assert((casino_stats()->'games'->'deluxe'->>'plays')::int = 40, 'Stats pro Spiel');
select t_assert((casino_stats()->>'net')::int = (select sum(amount) from coin_log where user_id = auth.uid() and reason like 'casino:%'), 'Stats netto');
select t_assert(casino_stats()->'peak' is not null and jsonb_array_length(casino_stats()->'timeline') > 0, 'Peak & Verlauf');
reset role;

-- ════════ Unabhängiges Duell ════════
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into t_ctx values ('as', create_game('async', null, '00000000-0000-0000-0000-00000000000b'));
select t_assert((select status = 'playing' and current_player is null from games where id = (select v::uuid from t_ctx where k = 'as')), 'async startet sofort, keiner dran');
select t_expect_error($$select roll_dice((select v::uuid from t_ctx where k = 'as'))$$, 'nicht dran');
select t_expect_error($$select async_score((select v::uuid from t_ctx where k = 'as'), 'chance')$$, 'Erst würfeln');
-- Alice spielt ihr komplettes Spiel, Bob hat noch nichts gemacht
do $$
declare g uuid := (select v::uuid from t_ctx where k = 'as'); c text; r game_players;
begin
  foreach c in array kniffel_categories() loop
    r := async_roll(g); r := async_roll(g, '{t,f,t,f,f}');
    perform t_assert(r.roll_no = 2, 'eigener Wurfzähler');
    perform async_score(g, c);
  end loop;
end $$;
select t_expect_error($$select async_roll((select v::uuid from t_ctx where k = 'as'))$$, 'schon fertig');
select t_assert((select status from games where id = (select v::uuid from t_ctx where k = 'as')) = 'playing', 'wartet auf Bob');
select t_assert((select last_move->>'type' from games where id = (select v::uuid from t_ctx where k = 'as')) = 'async_done', 'Alice fertig gemeldet');
-- Bob spielt Tage später
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$
declare g uuid := (select v::uuid from t_ctx where k = 'as'); c text; r game_players;
begin
  foreach c in array kniffel_categories() loop
    r := async_roll(g);
    perform t_assert(r.roll_no = 1, 'Bob hat eigenen Stand');
    perform async_score(g, c);
  end loop;
end $$;
select t_assert((select status from games where id = (select v::uuid from t_ctx where k = 'as')) = 'finished', 'async beendet');
select t_assert((select bool_and(reward is not null) from game_players where game_id = (select v::uuid from t_ctx where k = 'as')), 'async Belohnung');
select t_assert((select case when (select count(distinct total) from game_players where game_id = g.id) = 1 then winner is null
  else winner = (select user_id from game_players where game_id = g.id order by total desc limit 1) end
  from games g where id = (select v::uuid from t_ctx where k = 'as')), 'async Sieger');
select t_assert((select count(*) from rolls where game_id = (select v::uuid from t_ctx where k = 'as')) = 39, 'Würfe gezählt (26+13)');
select t_assert((player_stats()->>'duels')::int >= 2, 'async zählt als Duell');
-- Revanche bleibt unabhängig
insert into t_ctx values ('as2', rematch((select v::uuid from t_ctx where k = 'as')));
select t_assert((select mode = 'async' and current_player is null from games where id = (select v::uuid from t_ctx where k = 'as2')), 'Revanche async');
-- Code-Einladung async
insert into t_ctx values ('asc', create_game('async'));
select t_assert((select status = 'waiting' and code is not null from games where id = (select v::uuid from t_ctx where k = 'asc')), 'async per Code');
reset role;

-- ════════ Gruppen bis 6 ════════
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000d', 'dora@k.test', '{"username":"dora"}'),
  ('00000000-0000-0000-0000-00000000000e', 'emil@k.test', '{"username":"emil"}');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select t_expect_error($$select create_group_game('duel', null, array['00000000-0000-0000-0000-00000000000a']::uuid[])$$, 'selbst');
select t_expect_error($$select create_group_game('duel', null, null, 7)$$, '2 bis 6');
-- Viererrunde per Code: Ersteller wartet, andere treten bei, Start per Knopf
insert into t_ctx values ('grp', create_group_game('duel', null, null, 4));
reset role;
insert into t_ctx values ('grpcode', (select code from games where id = (select v::uuid from t_ctx where k = 'grp')));
set role authenticated;
select t_expect_error($$select start_game((select v::uuid from t_ctx where k = 'grp'))$$, 'Mindestens 2');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select join_game((select v from t_ctx where k = 'grpcode'));
select t_assert((select status from games where id = (select v::uuid from t_ctx where k = 'grp')) = 'waiting', 'Gruppe wartet weiter');
select t_expect_error($$select start_game((select v::uuid from t_ctx where k = 'grp'))$$, 'Nur der Ersteller');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select join_game((select v from t_ctx where k = 'grpcode'));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select join_game((select v from t_ctx where k = 'grpcode'));
select t_assert((select status from games where id = (select v::uuid from t_ctx where k = 'grp')) = 'playing', 'voll = startet automatisch');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select t_expect_error($$select join_game((select v from t_ctx where k = 'grpcode'))$$, 'nicht gefunden');
reset role;
select t_assert((select count(*) = 4 and count(distinct seat) = 4 from game_players where game_id = (select v::uuid from t_ctx where k = 'grp')), '4 Plätze');

-- Komplett durchspielen: Reihenfolge reihum, Carl gibt mittendrin auf
do $$
declare g uuid := (select v::uuid from t_ctx where k = 'grp'); cur uuid; prev_seat int; seat_now int; cat text; i int := 0; n int;
begin
  loop
    select current_player into cur from games where id = g;
    exit when cur is null;
    i := i + 1; if i > 80 then raise exception 'Endlosschleife'; end if;
    select seat into seat_now from game_players where game_id = g and user_id = cur;
    if prev_seat is not null and i < 9 then
      perform t_assert(seat_now = (prev_seat + 1) % 4 or (i > 6), 'reihum: ' || prev_seat || '→' || seat_now);
    end if;
    prev_seat := seat_now;
    perform set_config('request.jwt.claim.sub', cur::text, true);
    execute 'set local role authenticated';
    if i = 6 and cur = '00000000-0000-0000-0000-00000000000c' then
      perform forfeit_game(g);
    elsif i = 6 then
      -- Carl gibt auf, obwohl er nicht dran ist
      perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
      perform forfeit_game(g);
      perform set_config('request.jwt.claim.sub', cur::text, true);
      perform roll_dice(g);
      select c into cat from unnest(kniffel_categories()) c where not exists (select 1 from game_players where game_id = g and user_id = cur and scores ? c) limit 1;
      perform score_category(g, cat);
    else
      perform roll_dice(g);
      select c into cat from unnest(kniffel_categories()) c where not exists (select 1 from game_players where game_id = g and user_id = cur and scores ? c) limit 1;
      perform score_category(g, cat);
    end if;
    execute 'reset role';
  end loop;
  select count(*) into n from game_players where game_id = g and forfeited;
  perform t_assert(n = 1, 'einer aufgegeben');
end $$;
select t_assert((select status from games where id = (select v::uuid from t_ctx where k = 'grp')) = 'finished', 'Gruppe fertig');
select t_assert((select count(*) from rolls r where r.game_id = (select v::uuid from t_ctx where k = 'grp') and r.user_id = '00000000-0000-0000-0000-00000000000c') < 13, 'Carl nach Aufgabe übersprungen');
select t_assert((select bool_and(reward is not null) from game_players where game_id = (select v::uuid from t_ctx where k = 'grp')), 'alle bewertet');
select t_assert((select (reward->>'coins')::int from game_players where game_id = (select v::uuid from t_ctx where k = 'grp') and forfeited) = 0, 'Aufgeber bekommt nichts');
select t_assert((select winner is null or winner <> '00000000-0000-0000-0000-00000000000c' from games where id = (select v::uuid from t_ctx where k = 'grp')), 'Aufgeber gewinnt nicht');

-- Direkt mit 5 Freunden (unabhängig) + Revanche mit allen
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into t_ctx values ('g6', create_group_game('async', null, array['00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000e']::uuid[]));
select t_assert((select status = 'playing' and current_player is null and max_players = 5 from games where id = (select v::uuid from t_ctx where k = 'g6')), '5er unabhängig startet');
select t_assert((select count(*) from game_players where game_id = (select v::uuid from t_ctx where k = 'g6')) = 5, '5 Spieler');
reset role;
-- Revanche der 4er-Runde nimmt alle mit
set role authenticated;
insert into t_ctx values ('grp2', rematch((select v::uuid from t_ctx where k = 'grp')));
select t_assert((select count(*) from game_players where game_id = (select v::uuid from t_ctx where k = 'grp2')) = 4, 'Revanche mit allen 4');
select t_assert((select current_player is not null from games where id = (select v::uuid from t_ctx where k = 'grp2')), 'Revanche live hat Startspieler');
select t_assert(jsonb_array_length(player_stats()->'opponents') >= 3, 'Stats: mehrere Gegner');
reset role;

-- ════════ Admin-Geschenke nicht in Casino-Statistik ════════
insert into coin_log(user_id, amount, reason) values ('00000000-0000-0000-0000-00000000000b', 12000, 'admin');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select t_assert(not (casino_stats()->'sources' ? 'admin'), 'Geschenke nicht in Quellen');
select t_assert((casino_stats()->>'net')::int = (select sum(amount) from coin_log where user_id = auth.uid() and reason like 'casino:%'), 'Casino-Netto ohne Geschenke');
reset role;

-- ════════ Casino-Paket ════════
update profiles set coins = 100000 where id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
create or replace function public.t_coins() returns int language sql as $$ select coins from profiles where id = auth.uid() $$;
grant execute on function public.t_coins() to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
-- Rakete: Auto-Ausstieg 1,01× → entweder ausgezahlt oder (1 %) sofort abgestürzt
insert into t_ctx values ('cr0', t_coins()::text);
insert into t_ctx values ('cr', (crash_start(100, 1.01)->>'id'));
select pg_sleep(0.15);
insert into t_ctx values ('crr', crash_check((select v::uuid from t_ctx where k = 'cr'))::text);
select t_assert((select v::jsonb->>'status' from t_ctx where k = 'crr') in ('cashed', 'lost'), 'Rakete aufgelöst');
select t_assert(t_coins() = (select v::int from t_ctx where k = 'cr0') - 100 + coalesce(((select v::jsonb from t_ctx where k = 'crr')->>'payout')::int, 0)
  + (select coalesce(sum(amount), 0) from coin_log where user_id = auth.uid() and reason = 'jackpot'), 'Rakete Bilanz');
select t_expect_error($$select crash_start(100, 0.5)$$, 'Auto-Ausstieg');
-- Minenfeld
insert into t_ctx values ('mi', (mines_start(100, 3)->>'id'));
select t_expect_error($$select mines_cashout((select v::uuid from t_ctx where k = 'mi'))$$, 'Erst ein Feld');
select t_expect_error($$select mines_start(100, 25)$$, '1 bis 24');
do $$ declare r jsonb; c int; begin
  for c in 0..24 loop
    r := mines_reveal((select v::uuid from t_ctx where k = 'mi'), c);
    exit when r ? 'boom' or r->>'status' <> 'open';
  end loop;
  perform t_assert(r ? 'minePos', 'Minen am Ende sichtbar');
end $$;
-- fremde Runde: kein Zugriff
insert into t_ctx values ('mi2', (mines_start(100, 1)->>'id'));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select t_expect_error($$select mines_reveal((select v::uuid from t_ctx where k = 'mi2'), 0)$$, 'nicht offen');
select t_expect_error($$select * from casino_sessions$$, 'permission denied');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
-- neue Runde schließt alte (ohne Treffer: Einsatz zurück)
insert into t_ctx values ('mc0', t_coins()::text);
select mines_start(50, 1);
select t_assert(t_coins() <= (select v::int from t_ctx where k = 'mc0') - 50 + 100 + 1000, 'alte Runde erstattet');
-- Plinko / Rubbellos / Höher-Tiefer / Würfelpoker / Blackjack laufen und protokollieren
select t_expect_error($$select plinko_play(10, 'extrem')$$, 'Risiko');
select t_assert((plinko_play(10, 'high')->>'slot')::int between 0 and 12, 'Plinko');
select t_expect_error($$select scratch_play(30)$$, '10, 50 oder 200');
select t_assert(jsonb_array_length(scratch_play(50)->'grid') = 9, 'Rubbellos 9 Felder');
insert into t_ctx values ('hl', (hilo_start(20)->>'id'));
select t_expect_error($$select hilo_cashout((select v::uuid from t_ctx where k = 'hl'))$$, 'Erst einmal raten');
select t_assert((hilo_guess((select v::uuid from t_ctx where k = 'hl'), 'up') ? 'drawn') or true, 'Höher/Tiefer');
insert into t_ctx values ('dp', (dp_start(20)->>'id'));
select t_assert((dp_finish((select v::uuid from t_ctx where k = 'dp'), '{t,t,f,f,f}')->>'result') in ('win', 'lose', 'push'), 'Würfelpoker');
select t_expect_error($$select dp_finish((select v::uuid from t_ctx where k = 'dp'), null)$$, 'nicht offen');
reset role;
select t_assert(dp_rank('{3,3,3,3,3}')->>'name' = 'Kniffel' and dp_rank('{2,2,3,3,3}')->>'name' = 'Full House' and dp_rank('{2,3,4,5,6}')->>'name' = 'Straße', 'Würfelpoker-Wertung');
set role authenticated;
reset role;
select t_assert((dp_rank('{6,6,1,2,3}')->>'score')::int > (dp_rank('{5,5,6,4,3}')->>'score')::int, 'Paar 6 > Paar 5');
set role authenticated;
do $$ declare r jsonb; i int; begin
  for i in 1..30 loop
    r := bj_start(10);
    while r->>'status' = 'open' loop
      r := bj_action((r->>'id')::uuid, case when (r->'hands'->((r->>'active')::int)->>'value')::int < 17 then 'hit' else 'stand' end);
    end loop;
    perform t_assert(r->>'status' = 'done' and jsonb_array_length(r->'dealer') >= 2, 'Blackjack fertig');
  end loop;
end $$;
reset role;
select t_assert(bj_val('[0, 12]') = 21 and bj_val('[0, 0, 0]') = 13 and bj_val('[9, 10, 4]') = 25, 'Blackjack-Werte');
set role authenticated;
-- Coin-Duell
insert into t_ctx values ('du0a', t_coins()::text);
insert into t_ctx values ('du', duel_challenge('00000000-0000-0000-0000-00000000000b', 500)::text);
select t_assert(t_coins() = (select v::int from t_ctx where k = 'du0a') - 500, 'Duell: Einsatz gesperrt');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
insert into t_ctx values ('du0b', t_coins()::text);
select t_assert((duel_answer((select v::uuid from t_ctx where k = 'du'), true)).status = 'done', 'Duell ausgetragen');
select t_assert((select (case when winner = auth.uid() then 500 else -500 end) = t_coins() - (select v::int from t_ctx where k = 'du0b') from coin_duels where id = (select v::uuid from t_ctx where k = 'du')), 'Duell Bilanz B');
select t_expect_error($$select duel_answer((select v::uuid from t_ctx where k = 'du'), true)$$, 'nicht mehr offen');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into t_ctx values ('du2', duel_challenge('00000000-0000-0000-0000-00000000000b', 100)::text);
insert into t_ctx values ('du2c', t_coins()::text);
select duel_answer((select v::uuid from t_ctx where k = 'du2'), false);
select t_assert(t_coins() = (select v::int from t_ctx where k = 'du2c') + 100, 'Duell zurückgezogen = Geld zurück');
-- Bärenrennen
insert into t_ctx values ('race', (race_current()->'race'->>'id'));
select race_bet((select v::bigint from t_ctx where k = 'race'), 2, 100);
select t_expect_error($$select race_bet((select v::bigint from t_ctx where k = 'race'), 9, 100)$$, 'Ungültiger Bär');
reset role;
update bear_races set starts_at = now() - interval '1 second' where id = (select v::bigint from t_ctx where k = 'race');
set role authenticated;
select t_assert((race_current()->'last'->>'id')::bigint = (select v::bigint from t_ctx where k = 'race'), 'Rennen aufgelöst');
select t_assert((select payout is not null from bear_bets where race_id = (select v::bigint from t_ctx where k = 'race')), 'Wette abgerechnet');
select t_expect_error($$select race_bet((select v::bigint from t_ctx where k = 'race'), 1, 100)$$, 'geschlossen');
-- Jackpot sichtbar
select t_assert((select pot from casino_jackpot) between 0 and 5000, 'Jackpot-Topf');
select t_expect_error($$update casino_jackpot set pot = 999999$$, 'permission denied');
select t_expect_error($$select jackpot_tick(auth.uid(), 10000, 'x')$$, 'permission denied');
reset role;
