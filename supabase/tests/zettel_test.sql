-- 6er-Regeln v2 + geteilte Zettel (läuft nach kniffel6_test.sql, nutzt dessen Helfer)
\set QUIET on
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
delete from t_ctx;
create or replace function public.t_z(k text) returns uuid language sql as $$ select v::uuid from t_ctx where t_ctx.k = $1 $$;
grant execute on function public.t_z(text) to authenticated;
create or replace function public.t_vals(p_var text, p_cat text) returns int[] language sql as $$ select array_agg(pts order by pts) from kniffel_values where variant = p_var and cat = p_cat and pts > 0 $$;

-- ── Regeln ──
-- Weiterer Kniffel (0032)
reset role;
select t_assert(kniffel_rules(null) = '{"extraBonus":true,"joker":true,"xb":50}' and kniffel_rules('{"xb":999}')->>'xb' = '50', 'klassisch höchstens +50');
select t_assert(kniffel_rules('{"variant":"six","v":4}') = '{"variant":"six","extraBonus":false,"joker":false,"v":4}', '6er: aus');
select t_assert(kniffel_rules('{"variant":"six","v":4,"extraBonus":true,"xb":500}') = '{"variant":"six","extraBonus":true,"joker":false,"v":4,"xb":75}', '6er: auf Wunsch +75');
select t_assert(kniffel_xpts('{"extraBonus":true}') = 100 and kniffel_xpts('{}') = 100 and kniffel_xpts('{"extraBonus":false,"xb":50}') = 0 and kniffel_xpts('{"variant":"six"}') = 0, 'alte Partien behalten +100');
select t_assert(zettel_bonus_ok(r, '{"kniffel":75}', 150) and not zettel_bonus_ok(r, '{"kniffel":75}', 100) and not zettel_bonus_ok(r, '{"kniffel":0,"kniffel5":50}', 75)
  and not zettel_bonus_ok(r || '{"extraBonus":false}', '{"kniffel":75}', 75), 'Zettel 6er') from (select kniffel_rules('{"variant":"six","v":4,"extraBonus":true}') r) q;
select t_assert(zettel_bonus_ok('{"extraBonus":true,"xb":50}', '{"kniffel":50}', 150) and not zettel_bonus_ok('{"extraBonus":true}', '{"kniffel":50}', 50) and not zettel_bonus_ok('{"extraBonus":true,"xb":50}', '{"kniffel":50}', 650), 'Zettel klassisch');
-- 6er online: zweiter 6er-Kniffel zählt, 5 Gleiche nicht; gilt live und unabhängig
do $$
declare g uuid; md text; x int; d record;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
  foreach md in array array['solo', 'async'] loop
    g := create_game(md, '{"variant":"six","v":4,"extraBonus":true}', case when md = 'async' then '00000000-0000-0000-0000-00000000000b'::uuid end);
    for d in select * from (values (1, '{5,5,5,5,5,5}'::int[], 'kniffel', 0), (2, '{5,5,5,5,5,1}', 'kniffel5', 0), (3, '{2,2,2,2,2,1}', 'chance', 0), (4, '{2,2,2,2,2,2}', 'fourKind', 75)) v(n, w, c, b) order by n loop
      if md = 'solo' then perform roll_dice(g); update games set dice = d.w where id = g; perform score_category(g, d.c);
      else perform async_roll(g); update game_players set dice = d.w where game_id = g and user_id = auth.uid(); perform async_score(g, d.c); end if;
      select kniffel_bonus into x from game_players where game_id = g and user_id = auth.uid();
      perform t_assert(x = d.b, md || ' ' || d.c || ' Extra ' || x);
    end loop;
    delete from games where id = g;
  end loop;
end $$;
select t_assert(kniffel_rules('{"variant":"six"}') = '{"variant":"six","extraBonus":false,"joker":false}', 'ohne v: alte Regeln');
select t_assert(kniffel_rules('{"variant":"six","v":2}')->>'v' = '2', 'v2 bleibt');
select t_assert(cardinality(kniffel_cats('{"variant":"six","v":2}')) = 22 and cardinality(kniffel_cats('{"variant":"six"}')) = 23, '22 neue, 23 alte Felder');
select t_assert(not kniffel_cats('{"variant":"six","v":2}') && '{onePair,fiveKind}', 'Ein Paar und Fünferpasch weg');
select t_assert(kniffel_sum('{"variant":"six","v":2}', '{"ones":3,"twos":10,"sixes":30,"fives":30}', 0) = 173, 'Bonus ab 73');
select t_assert(kniffel_sum('{"variant":"six","v":2}', '{"ones":2,"twos":10,"sixes":30,"fives":30}', 0) = 72, 'kein Bonus bei 72');
select t_assert(kniffel_sum('{"variant":"six"}', '{"ones":3,"twos":10,"sixes":30,"fives":30}', 0) = 73, 'alte Partie: 73 ohne Bonus');
select t_assert(t_vals('six2', 'threeKind') = (select array_agg(x) from generate_series(6, 36) x) and t_vals('six2', 'fourKind') = t_vals('six2', 'threeKind'), 'Pasch 6–36');
select t_assert(t_vals('six2', 'twoPairs') = (select array_agg(x) from generate_series(8, 34) x), 'Zwei Paare 8–34');
select t_assert(t_vals('six2', 'superChance') = (select array_agg(x * 2) from generate_series(6, 36) x), 'Superchance doppelt');
select t_assert(t_vals('six2', 'threePairs') = '{35}' and t_vals('six2', 'tower') = '{40}' and t_vals('six2', 'villa') = '{45}', 'feste Werte');
select t_assert(t_vals('six', 'threeKind') = '{3,6,9,12,15,18}', 'alte Werte unberührt');

-- v3: Straßen 30/40/50, Full House 25, 6er-Kniffel 75, Rest wie v2
select t_assert(kniffel_rules('{"variant":"six","v":3}')->>'v' = '3' and cardinality(kniffel_cats('{"variant":"six","v":3}')) = 22, 'v3 bleibt, 22 Felder');
select t_assert(t_vals('six3', 'smallStraight') = '{30}' and t_vals('six3', 'largeStraight') = '{40}' and t_vals('six3', 'fullStraight') = '{50}', 'v3 Straßen');
select t_assert(t_vals('six3', 'fullHouse') = '{25}' and t_vals('six3', 'kniffel') = '{75}' and t_vals('six3', 'kniffel5') = '{50}', 'v3 Full House und Kniffel');
select t_assert(t_vals('six3', c) = t_vals('six2', c), 'v3 wie v2: ' || c) from unnest(kniffel_cats('{"variant":"six","v":3}')) c where kniffel6_fixed3(c) is null;
select t_assert(t_vals('six2', 'smallStraight') = '{15}', 'v2 unberührt');
select t_assert(kniffel_sum('{"variant":"six","v":3}', '{"ones":3,"twos":10,"sixes":30,"fives":30}', 0) = 173, 'v3 Bonus ab 73');
-- v5: Kleine Straße 4, Große 5 in Folge, sonst wie v4
select t_assert(kniffel_cats('{"variant":"six","v":5}') = kniffel_cats('{"variant":"six","v":4}') and kniffel_variant('{"variant":"six","v":5}') = 'six3'
  and kniffel_sum('{"variant":"six","v":5}', '{"ones":3,"twos":10,"sixes":30,"fives":30}', 0) = 118
  and kniffel_rules('{"variant":"six","v":5,"extraBonus":true}') = '{"variant":"six","extraBonus":true,"joker":false,"v":5,"xb":75}', 'v5 = Felder, Bonus und Schalter von v4');
select t_assert(kniffel_points('{"variant":"six","v":5}', '{1,2,3,4,4,6}', 'smallStraight', false) = 30 and kniffel_points('{"variant":"six","v":4}', '{1,2,3,4,4,6}', 'smallStraight', false) = 0
  and kniffel_points('{"variant":"six","v":5}', '{1,2,3,4,5,5}', 'largeStraight', false) = 40, 'v5 Straßen, v4 unberührt');
-- v6: gleiche Paare zählen, sonst wie v5
select t_assert(kniffel_cats('{"variant":"six","v":6}') = kniffel_cats('{"variant":"six","v":5}')
  and kniffel_sum('{"variant":"six","v":6}', '{"ones":3,"twos":10,"sixes":30,"fives":30}', 0) = 118
  and kniffel_rules('{"variant":"six","v":6,"extraBonus":true}') = '{"variant":"six","extraBonus":true,"joker":false,"v":6,"xb":75}', 'v6 = Felder, Bonus und Schalter von v5');
select t_assert(kniffel_points('{"variant":"six","v":6}', '{5,2,5,5,2,5}', 'threePairs', false) = 35 and kniffel_points('{"variant":"six","v":5}', '{5,2,5,5,2,5}', 'threePairs', false) = 0
  and kniffel_points('{"variant":"six","v":6}', '{5,5,5,5,1,2}', 'twoPairs', false) = 23, 'v6 Paare, v5 unberührt');
select t_assert(t_vals('six6', 'twoPairs') = (select array_agg(x) from generate_series(6, 36) x) and t_vals('six6', 'threePairs') = '{35}', 'v6 Zwei Paare 6–36');
select t_assert(t_vals('six6', c) = t_vals('six3', c), 'v6 Werte wie v5: ' || c) from unnest(kniffel_cats('{"variant":"six","v":6}')) c where c <> 'twoPairs';
-- v4: wie v3, Bonus 45
select t_assert(kniffel_rules('{"variant":"six","v":4}')->>'v' = '4' and kniffel_cats('{"variant":"six","v":4}') = kniffel_cats('{"variant":"six","v":3}') and kniffel_variant('{"variant":"six","v":4}') = 'six3', 'v4 = Felder und Punkte von v3');
select t_assert(kniffel_sum('{"variant":"six","v":4}', '{"ones":3,"twos":10,"sixes":30,"fives":30}', 0) = 118, 'v4 Bonus 45 ab 73');
select t_assert(kniffel_sum('{"variant":"six","v":4}', '{"ones":2,"twos":10,"sixes":30,"fives":30}', 0) = 72, 'v4 kein Bonus bei 72');
select t_assert(kniffel_points('{"variant":"six","v":4}', '{1,2,3,4,5,6}', 'fullStraight', false) = 50, 'v4 Autobahn 50');
select t_assert(kniffel_points('{"variant":"six","v":3}', '{1,2,3,4,5,6}', 'fullStraight', false) = 50, 'v3 Autobahn 50');

-- ── Online mit v2 ──
set role authenticated;
select t_as(:A);
insert into t_ctx values ('g', create_group_game('async', '{"variant":"six","v":2}', array[:B]::uuid[]));
select t_expect_error($$select async_score(t_z('g'), 'chance')$$, 'Erst würfeln');
do $$ declare c text; r game_players; begin
  r := async_roll(t_z('g')); perform t_expect_error($q$select async_score(t_z('g'), 'onePair')$q$, 'Unbekannte Kategorie');
  r := async_score(t_z('g'), 'superChance');
  perform t_assert((r.scores->>'superChance')::int = 2 * (select sum(x) from unnest(r.dice) x), 'Superchance = Summe × 2, nur einmal verdoppelt');
end $$;
select t_as(:B); select forfeit_game(t_z('g')); select t_as(:A);
select t_assert((select status = 'finished' from games where id = t_z('g')), 'v2 beendet');
insert into t_ctx values ('old', create_group_game('duel', '{"variant":"six"}', array[:B]::uuid[]));
select forfeit_game(t_z('old'));
insert into t_ctx values ('rm', rematch(t_z('old')));
select t_assert((select rules->>'v' = '6' from games where id = t_z('rm')), 'Revanche nach aktuellen Regeln');

-- ── Geteilter Zettel ──
insert into t_ctx values ('z', gen_random_uuid()::text), ('z2', gen_random_uuid()::text);
create temp table zr as select '{"variant":"six","v":2}'::jsonb r;
create or replace function pg_temp.pl(u text, g boolean, s jsonb default '{}') returns jsonb language sql as $$ select jsonb_build_object('id', u, 'name', 'egal', 'guest', g, 'scores', s, 'bonus', 0) $$;
select zettel_create(t_z('z'), 'Stammtisch', r, jsonb_build_array(pg_temp.pl(:A, false), pg_temp.pl('g1', true, '{"chance":20}')), 0) from zr;
select zettel_create(t_z('z'), 'x', '{}', '[]', 0); -- doppelt senden
select t_assert((select count(*) = 1 and min(name) = 'Stammtisch' and min(rev) = 1 from zettel where id = t_z('z')), 'angelegt, doppelt harmlos');
select t_expect_error($$insert into zettel(id, owner, rules, players, members) values (gen_random_uuid(), auth.uid(), '{}', '[]', '{}')$$, 'permission denied');
select t_expect_error($$update zettel set cur = 1$$, 'permission denied');
select t_as(:B);
select t_assert((select count(*) from zettel) = 0, 'Fremde sehen nichts');
select t_expect_error($$select zettel_ops(t_z('z'), '[]')$$, 'nicht gefunden');
select t_expect_error($$select zettel_add(t_z('z'), auth.uid())$$, 'nicht gefunden');
select t_expect_error($$select zettel_finish(t_z('z'))$$, 'nicht gefunden');
select t_expect_error($$select zettel_create(t_z('z'), '', '{}', '[]', 0)$$, 'Ungültig');
select t_as(:A);
-- eintragen: A dran → Gast dran; ungültige Werte abgelehnt
select zettel_ops(t_z('z'), jsonb_build_array(jsonb_build_object('p', :A, 'c', 'threeKind', 'v', 17)));
select t_assert((select players->0->'scores' = '{"threeKind":17}' and cur = 1 and rev = 2 from zettel where id = t_z('z')), 'eingetragen, Nächster dran');
select t_expect_error(format($$select zettel_ops(t_z('z'), '[{"p":"%s","c":"villa","v":44}]')$$, :A), 'Unmögliche');
select t_expect_error(format($$select zettel_ops(t_z('z'), '[{"p":"%s","c":"superChance","v":31}]')$$, :A), 'Unmögliche');
select t_expect_error(format($$select zettel_ops(t_z('z'), '[{"p":"%s","c":"chance","v":"20"}]')$$, :A), 'Unmögliche');
select t_expect_error(format($$select zettel_ops(t_z('z'), '[{"p":"%s","c":"onePair","v":2}]')$$, :A), 'Unbekannte');
-- B übernimmt den Platz vom Gast mitsamt Punkten, C kommt neu dazu
select zettel_add(t_z('z'), :B, 'g1');
select zettel_add(t_z('z'), :C);
select t_assert((select jsonb_array_length(players) = 3 and players->1->>'id' = :B and players->1->'scores' = '{"chance":20}' and not (players->1->>'guest')::boolean from zettel where id = t_z('z')), 'Gast übernommen');
select t_as(:B);
select t_assert((select count(*) from zettel) = 1, 'B sieht denselben Zettel');
select zettel_ops(t_z('z'), jsonb_build_array(jsonb_build_object('p', :B, 'c', 'villa', 'v', 45), jsonb_build_object('p', :B, 'c', 'chance', 'v', null, 'cur', 1)));
select t_assert((select players->1->'scores' = '{"villa":45}' and cur = 1 from zettel where id = t_z('z')), 'B trägt ein, Feld leeren, cur gesetzt');
-- C blendet aus, bleibt aber Mitspieler
select t_as(:C); select zettel_drop(t_z('z')); select t_assert((select count(*) from zettel) = 0, 'C ausgeblendet');
select t_as(:A);
select t_assert((select status = 'open' and jsonb_array_length(players) = 3 from zettel where id = t_z('z')), 'für die anderen offen');
select t_expect_error($$select zettel_finish(t_z('z'))$$, 'noch nicht voll');
-- alles füllen und werten
select zettel_ops(t_z('z'), (select jsonb_agg(jsonb_build_object('p', p, 'c', c, 'v', 0)) from unnest(kniffel_cats('{"variant":"six","v":2}')) c, unnest(array[:A, :B, :C]) p
  where not (p = :A and c = 'threeKind') and not (p = :B and c = 'villa')));
select zettel_finish(t_z('z')); select zettel_finish(t_z('z'));
select t_assert((select status = 'waiting' and mode = 'paper' and winner = :B from games where id = t_z('z')), 'wartet auf Bestätigung, B vorn');
select t_expect_error($$select zettel_ops(t_z('z'), '[]')$$, 'schon abgeschlossen');
select t_as(:B); select paper_answer(t_z('z'), true);
select t_assert((select status = 'finished' from games where id = t_z('z')), 'gewertet');
-- klassisch: Extra-Bonus nur mit Kniffel; Ersteller wirft für alle weg
select zettel_create(t_z('z2'), '', '{"extraBonus":true}', jsonb_build_array(pg_temp.pl(:B, false), pg_temp.pl(:A, false)), 0);
select zettel_ops(t_z('z2'), jsonb_build_array(jsonb_build_object('p', :B, 'c', 'kniffel', 'v', 50), jsonb_build_object('p', :B, 'b', 200)));
select t_assert((select (players->0->>'bonus')::int = 200 from zettel where id = t_z('z2')), 'Extra-Bonus');
select zettel_ops(t_z('z2'), jsonb_build_array(jsonb_build_object('p', :B, 'c', 'kniffel', 'v', 0)));
select t_assert((select (players->0->>'bonus')::int = 0 from zettel where id = t_z('z2')), 'Kniffel weg = Bonus weg');
select zettel_drop(t_z('z2'));
select t_assert((select status = 'aborted' from zettel where id = t_z('z2')), 'weggeworfen');
select t_expect_error($$select zettel_create(gen_random_uuid(), '', '{}', '[{"id":"g1","guest":true,"scores":{}}]', 0)$$, 'selbst mitspielen');
select t_expect_error(format($$select zettel_create(gen_random_uuid(), '', '{}', '[{"id":"%s","guest":false,"scores":{"chance":99}}]', 0)$$, :B), 'Unmögliche');
-- Gast umbenennen, Account nicht; Umrechnen auf v5
insert into t_ctx values ('z3', gen_random_uuid()::text);
select zettel_create(t_z('z3'), '', '{"variant":"six","v":2}', jsonb_build_array(pg_temp.pl(:B, false, '{"smallStraight":15,"largeStraight":0,"fullHouse":19,"kniffel":118,"threeKind":17,"villa":45}'), pg_temp.pl('g1', true), pg_temp.pl(:A, false)), 1);
select zettel_ops(t_z('z3'), jsonb_build_array(jsonb_build_object('p', 'g1', 'n', '  Oma Erna mit dem langen Namen'), jsonb_build_object('p', :B, 'n', 'Hacker')));
select t_assert((select players->1->>'name' = 'Oma Erna mit d' and players->0->>'name' <> 'Hacker' and cur = 1 from zettel where id = t_z('z3')), 'Gast umbenannt, Account nicht');
select t_as(:C); select t_expect_error($$select zettel_upgrade(t_z('z3'))$$, 'nicht gefunden');
select t_as(:A); select zettel_upgrade(t_z('z3')); select zettel_upgrade(t_z('z3'));
select t_assert((select rules->>'v' = '6' and cur = 1 and players->0->'scores' = '{"smallStraight":30,"largeStraight":0,"fullHouse":25,"kniffel":75,"threeKind":17,"villa":45}' and players->1->'scores' = '{}' from zettel where id = t_z('z3')), 'umgerechnet, gestrichen bleibt');
insert into t_ctx values ('z4', gen_random_uuid()::text);
select zettel_create(t_z('z4'), '', '{"variant":"six","v":3}', jsonb_build_array(pg_temp.pl(:A, false, '{"fullHouse":25,"chance":20}'), pg_temp.pl(:B, false)), 0);
select zettel_upgrade(t_z('z4'));
select t_assert((select rules->>'v' = '6' and players->0->'scores' = '{"fullHouse":25,"chance":20}' from zettel where id = t_z('z4')), 'v3 umgerechnet: nur der Bonus ändert sich');
reset role;

-- „Spannend bis zum Schluss“ für alle: nur der Ersteller schaltet, bleibt bei Revanche und Umrechnen
reset role;
insert into auth.users(id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000ee01', 'g1@x', '{"username":"GehA"}'), ('00000000-0000-0000-0000-00000000ee02', 'g2@x', '{"username":"GehB"}');
select t_assert(kniffel_rules('{"variant":"six","v":5,"secret":true}')->'secret' = 'true' and kniffel_rules('{"xb":50,"secret":true}')->'secret' = 'true'
  and not kniffel_rules('{"secret":false}') ? 'secret' and not kniffel_rules('{"secret":"x"}') ? 'secret', 'secret bleibt in den Regeln');
do $$ declare a uuid := '00000000-0000-0000-0000-00000000ee01'; b uuid := '00000000-0000-0000-0000-00000000ee02'; g uuid; z uuid := gen_random_uuid(); n int; begin
  perform set_config('request.jwt.claim.sub', a::text, false);
  g := create_group_game('async', '{"variant":"six","v":5,"secret":true}', array[b]);
  perform t_assert((select rules->'secret' = 'true' from games where id = g), 'beim Anlegen für alle');
  perform t_assert(not (game_secret(g, false)).rules ? 'secret', 'aus');
  update games set last_move = '{"type":"async_done"}' where id = g; select count(*) into n from push_queue;
  perform t_assert((game_secret(g, true)).rules = '{"variant":"six","v":5,"extraBonus":false,"joker":false,"secret":true}', 'an, Rest unverändert');
  perform t_assert((select count(*) from push_queue) = n, 'keine zweite Meldung');
  perform zettel_create(z, '', '{"variant":"six","v":4,"secret":true}', jsonb_build_array(jsonb_build_object('id', a, 'scores', '{}'::jsonb), jsonb_build_object('id', b, 'scores', '{}'::jsonb)), 0);
  perform t_assert((zettel_upgrade(z)).rules->'secret' = 'true', 'Umrechnen behält es');
  perform t_assert(not (zettel_secret(z, false)).rules ? 'secret' and (zettel_secret(z, true)).rules->'secret' = 'true', 'Zettel schalten');
  perform set_config('request.jwt.claim.sub', b::text, false);
  perform t_expect_error(format('select game_secret(%L, false)', g), 'erstellt hat');
  perform t_expect_error(format('select zettel_secret(%L, false)', z), 'angelegt hat');
  update games set status = 'finished' where id = g;
  g := rematch(g); -- eigene Anweisung, sonst sieht die Abfrage die neue Partie nicht
  perform t_assert((select rules->'secret' = 'true' from games where id = g), 'Revanche behält es');
end $$;
