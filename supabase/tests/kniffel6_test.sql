-- 6er-Kniffel online + Zettel (läuft nach game_test.sql, nutzt dessen Helfer und Spieler)
\set QUIET on
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
delete from t_ctx;
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
-- Zettel voller Nullen, einzelne Felder überschrieben
create or replace function public.t_sheet(r jsonb, o jsonb default '{}') returns jsonb language sql as $$
  select jsonb_object_agg(c, 0) || o from unnest(public.kniffel_cats(r)) c $$;
create or replace function public.t_p(u uuid, n text, s jsonb, b int default 0) returns jsonb language sql as $$
  select jsonb_build_object('user', u, 'name', n, 'scores', s, 'bonus', b) $$;
grant execute on function public.t_as(text), public.t_sheet(jsonb, jsonb), public.t_p(uuid, text, jsonb, int) to authenticated;

insert into t_ctx values ('six0', player_stats(:A)->>'games');
set role authenticated;
select t_as(:A);
-- ── Live, 2 Spieler, komplettes Spiel ──
insert into t_ctx values ('g', create_group_game('duel', '{"variant":"six","joker":true}', array[:B]::uuid[]));
select t_assert((select rules = '{"variant":"six","extraBonus":false,"joker":false}' from games where id = (select v::uuid from t_ctx where k = 'g')), 'Regeln normalisiert');
do $$
declare g uuid := (select v::uuid from t_ctx where k = 'g'); gr games; c text; t int; cur uuid; held boolean[];
begin
  foreach c in array kniffel_cats('{"variant":"six"}') loop
    for t in 1..2 loop
      select current_player into cur from games where id = g;
      perform t_as(cur::text);
      gr := roll_dice(g);
      perform t_assert(cardinality(gr.dice) = 6 and cardinality(gr.held) = 6, '6 Würfel');
      perform t_expect_error(format('select roll_dice(%L, %L)', g, '{t,f,f,f,f}'), 'Ungültige Auswahl');
      perform t_expect_error(format('select roll_dice(%L, %L)', g, '{t,t,t,t,t,t}'), 'Alle Würfel');
      perform set_held(g, '{f,t,f,f,f,t}');
      held := (select x.held from games x where id = g);
      perform t_assert(held = '{f,t,f,f,f,t}', 'halten');
      gr := roll_dice(g, held);
      perform score_category(g, c);
    end loop;
  end loop;
end $$;
select t_assert((select status = 'finished' from games where id = (select v::uuid from t_ctx where k = 'g')), '6er live beendet nach 23 Runden');
select t_assert((select count(*) = 2 and bool_and(reward is not null and total = kniffel_sum('{"variant":"six"}', scores, 0)) from game_players where game_id = (select v::uuid from t_ctx where k = 'g')), '6er Punkte + Belohnung');
insert into t_ctx values ('rm', rematch((select v::uuid from t_ctx where k = 'g')));
select t_assert((select rules->>'variant' = 'six' from games where id = (select v::uuid from t_ctx where k = 'rm')), 'Revanche bleibt 6er');
-- ── Unabhängig + Aufgeben ──
select t_as(:A);
insert into t_ctx values ('as', create_group_game('async', '{"variant":"six"}', array[:B]::uuid[]));
do $$ declare c text; r game_players; g uuid := (select v::uuid from t_ctx where k = 'as'); begin
  foreach c in array kniffel_cats('{"variant":"six"}') loop
    r := async_roll(g); r := async_roll(g, '{t,t,f,f,f,f}'); perform t_assert(cardinality(r.dice) = 6, 'async 6 Würfel'); perform async_score(g, c);
  end loop; end $$;
select t_expect_error($$select async_roll((select v::uuid from t_ctx where k = 'as'))$$, 'schon fertig');
select t_as(:B);
select forfeit_game((select v::uuid from t_ctx where k = 'as'));
select t_assert((select winner = :A from games where id = (select v::uuid from t_ctx where k = 'as')), 'async: Aufgeben = Sieg für A');
select t_assert((select (reward->>'xp')::int = 160 and reward->'parts'->0->>'k' = 'forfeit' from game_players where game_id = (select v::uuid from t_ctx where k = 'as') and user_id = :A), 'nach halbem Spiel gibt es Belohnung');
select t_as(:A);
select t_assert((player_stats()->'six'->>'games')::int = 2, '6er extra gezählt');
select t_assert(player_stats()->>'games' = (select v from t_ctx where k = 'six0'), 'klassische Statistik unberührt');

reset role;
select t_assert(kniffel_sum('{"variant":"six"}', '{"ones":4,"twos":8,"threes":12,"fours":16,"fives":20,"sixes":24}', 0) = 184, 'Bonus 100 ab 84');
select t_assert(kniffel_sum('{"variant":"six"}', '{"ones":3,"twos":8,"threes":12,"fours":16,"fives":20,"sixes":24}', 0) = 83, 'kein Bonus bei 83');
select t_assert((select array_agg(pts order by pts) from kniffel_values where variant = 'six' and cat = 'onePair') = '{0,2,4,6,8,10,12}', 'mögliche Werte');
select t_assert((select array_agg(pts order by pts) from kniffel_values where variant = 'six' and cat = 'kniffel') = '{0,106,112,118,124,130,136}', '6 Gleiche = Summe + 100');
select t_assert((select array_agg(pts order by pts) from kniffel_values where variant = 'six' and cat = 'under10') = '{0,40}', 'unter 10 = 40');
insert into t_ctx select 'w0', player_stats(:B)->>'losses';

-- ── Zettel: 2 Accounts + Gast ──
set role authenticated;
select t_as(:A);
insert into t_ctx values ('p1', gen_random_uuid()::text);
create temp table z as select '{"extraBonus":true}'::jsonb r;
select paper_submit((select v::uuid from t_ctx where k = 'p1'), r, jsonb_build_array(
  t_p(:A, 'x', t_sheet(r, '{"kniffel":50,"chance":30,"fullHouse":25}'), 100), t_p(:B, 'x', t_sheet(r, '{"chance":20}')), t_p(null, 'Oma', t_sheet(r, '{"chance":29}')))) from z;
select t_assert((select status = 'waiting' and mode = 'paper' and winner = :A and guests->0->>'name' = 'Oma' from games where id = (select v::uuid from t_ctx where k = 'p1')), 'Zettel wartet auf Bestätigung');
select t_assert((select total = 205 from game_players where game_id = (select v::uuid from t_ctx where k = 'p1') and user_id = :A), 'Server rechnet selbst');
-- doppelt gesendet = gleicher Zettel
select t_assert(paper_submit((select v::uuid from t_ctx where k = 'p1'), '{}', '[]') = (select v::uuid from t_ctx where k = 'p1'), 'Doppelt senden harmlos');
select t_expect_error($$select paper_answer((select v::uuid from t_ctx where k = 'p1'), true)$$, 'Mitspieler');
select t_expect_error($$select start_game((select v::uuid from t_ctx where k = 'p1'))$$, 'nicht starten');
select t_expect_error($$select paper_count((select v::uuid from t_ctx where k = 'p1'))$$, 'permission denied');
select t_as(:C);
select t_expect_error($$select paper_answer((select v::uuid from t_ctx where k = 'p1'), true)$$, 'nicht gefunden');
select t_expect_error($$select paper_submit((select v::uuid from t_ctx where k = 'p1'), '{}', '[]')$$, 'Ungültig');
select t_as(:B);
select paper_answer((select v::uuid from t_ctx where k = 'p1'), true);
select paper_answer((select v::uuid from t_ctx where k = 'p1'), true); -- zweites Mal egal
select t_assert((select status = 'finished' from games where id = (select v::uuid from t_ctx where k = 'p1')), 'bestätigt = zählt');
select t_assert((select bool_and((reward->>'xp')::int > 0) from game_players where game_id = (select v::uuid from t_ctx where k = 'p1')), 'Belohnung für beide');
select t_assert((player_stats()->>'losses')::int = (select v::int + 1 from t_ctx where k = 'w0'), 'Niederlage zählt');
-- Gast gewinnt: Niederlage für beide, kein Unentschieden
select t_as(:A);
insert into t_ctx values ('p2', gen_random_uuid()::text), ('l0', player_stats()->>'losses'), ('d0', player_stats()->>'draws');
select paper_submit((select v::uuid from t_ctx where k = 'p2'), r, jsonb_build_array(t_p(:A, '', t_sheet(r)), t_p(:B, '', t_sheet(r)), t_p(null, '', t_sheet(r, '{"chance":29}')))) from z;
select t_as(:B); select paper_answer((select v::uuid from t_ctx where k = 'p2'), true); select t_as(:A);
select t_assert((select winner is null and guest_won from games where id = (select v::uuid from t_ctx where k = 'p2')), 'Gast gewinnt');
select t_assert((player_stats()->>'losses')::int = (select v::int + 1 from t_ctx where k = 'l0') and player_stats()->>'draws' = (select v from t_ctx where k = 'd0'), 'Gast-Sieg = Niederlage');
select t_expect_error($$select rematch((select v::uuid from t_ctx where k = 'p2'))$$, 'Zettel');
-- Ablehnen
insert into t_ctx values ('p3', gen_random_uuid()::text);
select paper_submit((select v::uuid from t_ctx where k = 'p3'), '{"variant":"six"}', jsonb_build_array(t_p(:A, '', t_sheet('{"variant":"six"}', '{"tower":22}')), t_p(:B, '', t_sheet('{"variant":"six"}'))));
select t_as(:B); select paper_answer((select v::uuid from t_ctx where k = 'p3'), false); select t_as(:A);
select t_assert((select status = 'aborted' from games where id = (select v::uuid from t_ctx where k = 'p3')), 'abgelehnt = verworfen');
-- Nur Gäste: Statistik ja, Coins/XP nein
insert into t_ctx select 'xp', xp::text from profiles where id = :A;
insert into t_ctx values ('p4', gen_random_uuid()::text), ('g0', player_stats()->>'games');
select paper_submit((select v::uuid from t_ctx where k = 'p4'), r, jsonb_build_array(t_p(:A, '', t_sheet(r, '{"chance":30}')), t_p(null, 'Opa', t_sheet(r)))) from z;
select t_assert((player_stats()->>'games')::int = (select v::int + 1 from t_ctx where k = 'g0'), 'Gäste-Zettel in Statistik');
select t_assert((select xp::text from profiles where id = :A) = (select v from t_ctx where k = 'xp'), 'aber keine XP');
-- Quatsch wird abgelehnt
select t_expect_error(format($$select paper_submit(gen_random_uuid(), %L, %L)$$, r, jsonb_build_array(t_p(:A, '', t_sheet(r, '{"fullHouse":26}')))), 'Unmögliche') from z;
select t_expect_error(format($$select paper_submit(gen_random_uuid(), %L, %L)$$, r, jsonb_build_array(t_p(:A, '', t_sheet(r, '{"chance":"30"}')))), 'Unmögliche') from z;
select t_expect_error(format($$select paper_submit(gen_random_uuid(), %L, %L)$$, r, jsonb_build_array(t_p(:A, '', t_sheet(r) - 'chance'))), 'noch nicht voll') from z;
select t_expect_error(format($$select paper_submit(gen_random_uuid(), %L, %L)$$, r, jsonb_build_array(t_p(:A, '', t_sheet(r), 100))), 'Extra-Bonus') from z;
select t_expect_error(format($$select paper_submit(gen_random_uuid(), %L, %L)$$, r, jsonb_build_array(t_p(:B, '', t_sheet(r)))), 'selbst mitspielen') from z;
select t_expect_error(format($$select paper_submit(gen_random_uuid(), %L, %L)$$, r, jsonb_build_array(t_p(:A, '', t_sheet(r)), t_p(:A, '', t_sheet(r)))), 'doppelt') from z;
-- Tageslimit: nach 5 belohnten Zetteln keine Coins mehr
do $$ declare i int; g uuid; r jsonb := '{}'; begin
  for i in 1..5 loop
    perform t_as('00000000-0000-0000-0000-00000000000a'); g := gen_random_uuid();
    perform paper_submit(g, r, jsonb_build_array(t_p('00000000-0000-0000-0000-00000000000a', '', t_sheet(r, '{"chance":30}')), t_p('00000000-0000-0000-0000-00000000000b', '', t_sheet(r))));
    perform t_as('00000000-0000-0000-0000-00000000000b'); perform paper_answer(g, true);
  end loop;
  perform t_assert((select (reward->>'xp')::int = 0 and reward->>'note' like 'schon 5%' from game_players where game_id = g and user_id = auth.uid()), 'Tageslimit greift');
end $$;
reset role;
