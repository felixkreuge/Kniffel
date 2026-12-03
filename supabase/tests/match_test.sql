-- Tests: Spielesaal-Basis + Schiffe versenken
\set QUIET on
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'f1@k.test', '{"username":"fritz"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'f2@k.test', '{"username":"gabi"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'f3@k.test', '{"username":"hans"}');
create table if not exists public.t_m (k text primary key, v text);
grant all on public.t_m to authenticated;
create or replace function public.t_fleet() returns jsonb language sql immutable as $$
  select '[{"len":5,"x":0,"y":0,"dir":"h"},{"len":4,"x":0,"y":2,"dir":"h"},{"len":3,"x":0,"y":4,"dir":"h"},{"len":3,"x":0,"y":6,"dir":"h"},{"len":2,"x":0,"y":8,"dir":"h"}]'::jsonb $$;
grant execute on function public.t_fleet() to authenticated;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
select t_expect_error($$select match_create('ships', 'live', '{}', array['00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f3']::uuid[])$$, 'Maximal 2');
select t_expect_error($$select match_create('poker')$$, 'Unbekanntes Spiel');
-- Per Code mit Einsatz
insert into t_m values ('s1', match_create('ships', 'live', '{"again":true}', null, null, 100));
select t_assert((select status = 'waiting' and code is not null and pot = 100 from matches where id = (select v::uuid from t_m where k = 's1')), 'wartet mit Code + Pott');
reset role;
insert into t_m values ('code', (select code from matches where id = (select v::uuid from t_m where k = 's1')));
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);
select t_assert((join_any((select lower(v) from t_m where k = 'code'))->>'kind') = 'match', 'join_any findet Saal-Spiel');
select t_assert((select status = 'playing' and pot = 200 and state->>'phase' = 'place' from matches where id = (select v::uuid from t_m where k = 's1')), 'voll → startet, Pott 200');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f3', false);
select t_assert((select count(*) from matches where id = (select v::uuid from t_m where k = 's1')) = 0, 'Fremde sehen nichts');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
-- Platzieren: Fehler
select t_expect_error($$select ships_place((select v::uuid from t_m where k = 's1'), '[{"len":5,"x":0,"y":0,"dir":"h"}]')$$, 'Genau 5');
select t_expect_error($$select ships_place((select v::uuid from t_m where k = 's1'), jsonb_set(t_fleet(), '{0,x}', '7'))$$, 'ragt aus');
select t_expect_error($$select ships_place((select v::uuid from t_m where k = 's1'), jsonb_set(t_fleet(), '{1,y}', '1'))$$, 'berühren');
select t_expect_error($$select ships_shoot((select v::uuid from t_m where k = 's1'), 0)$$, 'kein Schießen');
select ships_place((select v::uuid from t_m where k = 's1'), t_fleet());
select t_assert((select count(*) from match_private) = 1, 'nur eigene Geheimdaten sichtbar');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);
select ships_place((select v::uuid from t_m where k = 's1'), t_fleet());
select t_assert((select state->>'phase' = 'battle' and turn is not null from matches where id = (select v::uuid from t_m where k = 's1')), 'Kampf beginnt');
select t_assert((select count(*) from match_private) = 1 and (select data->'ships' = t_fleet() from match_private), 'Gegnerflotte unsichtbar');
reset role;
-- Komplett durchspielen: wer dran ist, schießt systematisch
do $$
declare g uuid := (select v::uuid from t_m where k = 's1'); cur uuid; i int := 0; r jsonb; nx int; shots jsonb;
begin
  loop
    select turn into cur from matches where id = g;
    exit when cur is null or (select status from matches where id = g) <> 'playing';
    i := i + 1; if i > 300 then raise exception 'Endlosschleife'; end if;
    shots := coalesce((select state->'shots'->(cur::text) from matches where id = g), '[]');
    select x into nx from generate_series(0, 99) x where not exists (select 1 from jsonb_array_elements(shots) e where (e->>0)::int = x) order by x limit 1;
    perform set_config('request.jwt.claim.sub', cur::text, true);
    execute 'set local role authenticated';
    r := ships_shoot(g, nx);
    if i = 1 then
      perform t_expect_error(format('select ships_shoot(%L, %s)', g, nx), case when r->>'result' = 'miss' then 'nicht dran' else 'schon hingeschossen' end);
    end if;
    execute 'reset role';
  end loop;
end $$;
select t_assert((select status = 'finished' and array_length(winners, 1) = 1 and pot = 0 from matches where id = (select v::uuid from t_m where k = 's1')), 'Spiel beendet, Pott ausgezahlt');
select t_assert((select state ? 'fleets' from matches where id = (select v::uuid from t_m where k = 's1')), 'Flotten am Ende sichtbar');
select t_assert((select count(*) from coin_log where reason = 'pot' and amount = 200) = 1, 'Sieger bekommt 200 aus dem Pott');
select t_assert((select bool_and(reward is not null) from match_players where match_id = (select v::uuid from t_m where k = 's1')), 'Belohnungen');
-- Revanche + direkte Herausforderung + Aufgeben ohne Farming
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);
insert into t_m values ('s2', match_rematch((select v::uuid from t_m where k = 's1')));
select t_assert(match_rematch((select v::uuid from t_m where k = 's1')) = (select v::uuid from t_m where k = 's2'), 'Revanche einmalig');
select t_assert((select status = 'playing' and pot = 200 from matches where id = (select v::uuid from t_m where k = 's2')), 'Revanche läuft mit Einsatz');
select match_leave((select v::uuid from t_m where k = 's2'));
select t_assert((select status = 'finished' from matches where id = (select v::uuid from t_m where k = 's2')), 'Aufgabe beendet 2er');
select t_assert((select reward->>'note' from match_players where match_id = (select v::uuid from t_m where k = 's2') and user_id = '00000000-0000-0000-0000-0000000000f1') = 'zu früh aufgegeben', 'kein Farming');
-- Zeitablauf: zufällige Flotte + zufälliger Schuss
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f3', false);
insert into t_m values ('s3', match_create('ships', 'live', '{}', array['00000000-0000-0000-0000-0000000000f1']::uuid[]));
reset role;
update matches set deadline = now() - interval '1 second' where id = (select v::uuid from t_m where k = 's3');
set role authenticated;
select match_tick((select v::uuid from t_m where k = 's3'));
select t_assert((select state->>'phase' = 'battle' from matches where id = (select v::uuid from t_m where k = 's3')), 'Zeitablauf platziert Flotten');
reset role;
update matches set deadline = now() - interval '1 second' where id = (select v::uuid from t_m where k = 's3');
set role authenticated;
select match_tick((select v::uuid from t_m where k = 's3'));
select t_assert((select (state->>'progress')::int = 1 from matches where id = (select v::uuid from t_m where k = 's3')), 'Zeitablauf schießt');
-- Warteraum verlassen = Einsatz zurück
insert into t_m values ('c0', (select coins::text from profiles where id = auth.uid()));
insert into t_m values ('s4', match_create('ships', 'live', '{}', null, null, 50));
select match_leave((select v::uuid from t_m where k = 's4'));
select t_assert((select coins from profiles where id = auth.uid()) = (select v::int from t_m where k = 'c0'), 'Einsatz zurück');
select t_expect_error($$update matches set status = 'finished'$$, 'permission denied');
select t_expect_error($$select * from match_hidden$$, 'permission denied');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
select t_assert((match_stats()->'ships'->>'played')::int >= 2, 'Saal-Statistik');
reset role;

-- ════════ 🍺 Schocken ════════
reset role;
select t_assert(schocken_hand('{1,1,1}')->>'name' = 'Schock aus' and (schocken_hand('{1,1,1}')->>'deckel')::int = 13, 'Schock aus');
select t_assert(schocken_hand('{2,4,1}')->>'name' = 'Jule' and (schocken_hand('{4,1,2}')->>'deckel')::int = 7, 'Jule = 4-2-1, 7 Deckel');
select t_assert(schocken_hand('{1,2,1}')->>'name' = 'Schock doof' and (schocken_hand('{1,1,2}')->>'deckel')::int = 2, 'Schock doof = 1-1-2');
select t_assert((schocken_hand('{1,1,6}')->>'deckel')::int = 6 and schocken_hand('{6,1,1}')->>'name' = 'Schock 6', 'Schock 6');
select t_assert(schocken_hand('{5,5,5}')->>'name' = 'General' and schocken_hand('{3,4,5}')->>'name' = 'Straße', 'General & Straße');
select t_assert((schocken_hand('{4,2,1}')->>'score')::int > (schocken_hand('{6,1,1}')->>'score')::int, 'Jule schlägt Schock 6');
select t_assert((schocken_hand('{1,1,6}')->>'score')::int > (schocken_hand('{6,6,6}')->>'score')::int, 'Schock schlägt General');
select t_assert((schocken_hand('{6,6,6}')->>'score')::int > (schocken_hand('{4,5,6}')->>'score')::int, 'General schlägt Straße');
select t_assert((schocken_hand('{4,5,6}')->>'score')::int > (schocken_hand('{6,6,5}')->>'score')::int, 'Straße schlägt Zahl');
select t_assert((schocken_hand('{6,5,3}')->>'score')::int > (schocken_hand('{6,5,2}')->>'score')::int and schocken_hand('{3,6,5}')->>'name' = '6-5-3', 'Zahlen');

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
insert into t_m values ('sc', match_create('schocken', 'live', '{"halves":2,"flip6":true}', array['00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f3']::uuid[]));
select t_assert((select status = 'playing' and (state->>'pot')::int = 13 and jsonb_array_length(state->'round'->'order') = 3 from matches where id = (select v::uuid from t_m where k = 'sc')), 'Schocken startet');
reset role;
insert into t_m values ('sct', (select turn::text from matches where id = (select v::uuid from t_m where k = 'sc')));
set role authenticated;
select set_config('request.jwt.claim.sub', (select v from t_m where k = 'sct'), false);
select t_expect_error($$select schocken_stand((select v::uuid from t_m where k = 'sc'))$$, 'Erst würfeln');
select schocken_roll((select v::uuid from t_m where k = 'sc'));
-- Drehen testen: zwei Sechsen erzwingen
reset role;
update matches set state = jsonb_set(state, '{round,dice}', '[6,6,3]') where id = (select v::uuid from t_m where k = 'sc');
set role authenticated;
select schocken_flip((select v::uuid from t_m where k = 'sc'));
select t_assert((select state->'round'->'dice'->>0 = '1' and (state->'round'->>'mustRoll')::boolean from matches where id = (select v::uuid from t_m where k = 'sc')), 'Sechs gedreht');
select t_expect_error($$select schocken_stand((select v::uuid from t_m where k = 'sc'))$$, 'nochmal würfeln');
select schocken_roll((select v::uuid from t_m where k = 'sc'), '{f,f,f}');
select t_assert((select state->'round'->'dice'->>0 = '1' from matches where id = (select v::uuid from t_m where k = 'sc')), 'gedrehte Eins bleibt liegen');
select schocken_stand((select v::uuid from t_m where k = 'sc'));
select t_assert((select (state->'round'->>'maxRolls')::int = 2 from matches where id = (select v::uuid from t_m where k = 'sc')), 'Erster legt Wurfzahl fest (2)');
-- Nächster darf höchstens 2×
reset role;
insert into t_m values ('sct2', (select turn::text from matches where id = (select v::uuid from t_m where k = 'sc')));
set role authenticated;
select set_config('request.jwt.claim.sub', (select v from t_m where k = 'sct2'), false);
select schocken_roll((select v::uuid from t_m where k = 'sc'));
select schocken_roll((select v::uuid from t_m where k = 'sc'), '{t,f,f}');
select t_assert((select turn::text <> (select v from t_m where k = 'sct2') from matches where id = (select v::uuid from t_m where k = 'sc')), 'nach Limit automatisch weiter');
reset role;
-- Rest komplett durchspielen
do $$
declare g uuid := (select v::uuid from t_m where k = 'sc'); cur uuid; i int := 0; st jsonb; total int;
begin
  loop
    select turn, state into cur, st from matches where id = g;
    exit when cur is null or (select status from matches where id = g) <> 'playing';
    i := i + 1; if i > 3000 then raise exception 'Endlosschleife'; end if;
    -- Deckel-Erhaltung: Mitte + alle Spieler = 13
    select (st->>'pot')::int + coalesce(sum(value::text::int), 0) into total from jsonb_each(st->'deckel');
    perform t_assert(total = 13, 'immer 13 Deckel, war ' || total);
    perform set_config('request.jwt.claim.sub', cur::text, true);
    execute 'set local role authenticated';
    perform schocken_roll(g, null);
    if (select turn = cur and status = 'playing' and (state->'round'->>'rollNo')::int > 0 from matches where id = g) then
      perform schocken_stand(g);
    end if;
    execute 'reset role';
  end loop;
end $$;
select t_assert((select status = 'finished' and array_length(winners, 1) = 2 and state ? 'loser' from matches where id = (select v::uuid from t_m where k = 'sc')), 'Schocken: ein Verlierer, zwei Sieger');
select t_assert((select jsonb_array_length(state->'halfLosers') between 2 and 3 from matches where id = (select v::uuid from t_m where k = 'sc')), 'Halbzeiten gespielt');
select t_assert((select bool_and(reward is not null) from match_players where match_id = (select v::uuid from t_m where k = 'sc')), 'Schocken Belohnungen');
-- Kurzvariante + Zeitablauf
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
insert into t_m values ('sc2', match_create('schocken', 'live', '{"halves":1}', array['00000000-0000-0000-0000-0000000000f2']::uuid[]));
reset role;
update matches set deadline = now() - interval '1 second' where id = (select v::uuid from t_m where k = 'sc2');
insert into t_m values ('sc2t', (select turn::text from matches where id = (select v::uuid from t_m where k = 'sc2')));
set role authenticated;
select match_tick((select v::uuid from t_m where k = 'sc2'));
select t_assert((select state->'round'->'results' ? (select v from t_m where k = 'sc2t') from matches where id = (select v::uuid from t_m where k = 'sc2')), 'Zeitablauf: automatisch gewürfelt + gestanden');
reset role;
