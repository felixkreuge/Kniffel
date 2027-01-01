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
select t_expect_error($$select match_create('ships', 'live', '{}', array_fill('00000000-0000-0000-0000-0000000000f2'::uuid, array[6]))$$, 'Maximal 6');
select t_expect_error($$select match_create('quartett')$$, 'Unbekanntes Spiel');
-- Per Code mit Einsatz
insert into t_m values ('s1', match_create('ships', 'live', '{"again":true}', null, 2, 100));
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
insert into t_m values ('s4', match_create('ships', 'live', '{}', null, 2, 50));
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
select t_assert(pg_get_functiondef('match_bot_step(uuid)'::regprocedure) like '%2.6%' and pg_get_functiondef('schocken_finish_turn(uuid)'::regprocedure) like '%''held'', r->''held''%', 'Schocken: Würfe bleiben liegen');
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

-- ════════ 🃏 Mau-Mau ════════
create or replace function public.t_mm_cards(g uuid) returns int language sql as $$
  select (select coalesce(sum(jsonb_array_length(coalesce(data->'hand', '[]'))), 0) from match_private where match_id = g)::int
       + (select jsonb_array_length(data->'deck') + jsonb_array_length(coalesce(data->'discard', '[]')) from match_hidden where match_id = g) + 1 $$;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
insert into t_m values ('mm', match_create('maumau', 'live', '{"rounds":"multi","ace":true}', array['00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f3']::uuid[]));
select t_assert((select jsonb_array_length(data->'hand') = 5 from match_private where match_id = (select v::uuid from t_m where k = 'mm')), '5 Karten auf der Hand');
select t_assert((select count(*) = 1 from match_private where match_id = (select v::uuid from t_m where k = 'mm')), 'nur eigene Hand sichtbar');
select t_assert((select (state->'counts'->>'00000000-0000-0000-0000-0000000000f2')::int = 5 from matches where id = (select v::uuid from t_m where k = 'mm')), 'Kartenanzahl der anderen öffentlich');
reset role;
select t_assert(t_mm_cards((select v::uuid from t_m where k = 'mm')) = 32, '32 Karten');
-- Regelchecks am aktuellen Spieler
insert into t_m values ('mmt', (select turn::text from matches where id = (select v::uuid from t_m where k = 'mm')));
-- Karte, die er nicht hat
insert into t_m values ('mmx', (select c::text from generate_series(0, 31) c where not exists (select 1 from match_private where match_id = (select v::uuid from t_m where k = 'mm') and data->'hand' @> to_jsonb(c)) and c <> (select (state->>'top')::int from matches where id = (select v::uuid from t_m where k = 'mm')) limit 1));
set role authenticated;
select set_config('request.jwt.claim.sub', (select v from t_m where k = 'mmt'), false);
select t_expect_error($$select maumau_play((select v::uuid from t_m where k = 'mm'), (select v::int from t_m where k = 'mmx'))$$, 'hast du nicht');
select t_expect_error($$select maumau_pass((select v::uuid from t_m where k = 'mm'))$$, 'Erst ziehen');
reset role;
-- 7er-Regel: Top = 7 mit pending7, Spieler hat keine 7 → muss ziehen
update matches set state = state || '{"pending7": 2}' where id = (select v::uuid from t_m where k = 'mm');
update match_private set data = '{"hand":[1,2,3,9,10]}' where match_id = (select v::uuid from t_m where k = 'mm') and user_id = (select v::uuid from t_m where k = 'mmt');
set role authenticated;
select t_expect_error($$select maumau_play((select v::uuid from t_m where k = 'mm'), 1)$$, 'ziehen');
select maumau_draw((select v::uuid from t_m where k = 'mm'));
select t_assert((select jsonb_array_length(data->'hand') = 7 from match_private where match_id = (select v::uuid from t_m where k = 'mm')), '7er: 2 gezogen');
select t_assert((select turn::text <> (select v from t_m where k = 'mmt') from matches where id = (select v::uuid from t_m where k = 'mm')), 'danach weiter');
reset role;
-- Mau vergessen → 2 Strafkarten
insert into t_m values ('mmt2', (select turn::text from matches where id = (select v::uuid from t_m where k = 'mm')));
update matches set state = state || '{"top": 8, "wish": null, "pending7": 0}' where id = (select v::uuid from t_m where k = 'mm');  -- 7♦
update match_private set data = '{"hand":[9,20]}' where match_id = (select v::uuid from t_m where k = 'mm') and user_id = (select v::uuid from t_m where k = 'mmt2'); -- 8♦, 10♠
set role authenticated;
select set_config('request.jwt.claim.sub', (select v from t_m where k = 'mmt2'), false);
select t_assert((maumau_play((select v::uuid from t_m where k = 'mm'), 9)->>'penalty')::boolean, 'Mau vergessen = Strafe');
select t_assert((select jsonb_array_length(data->'hand') = 3 from match_private where match_id = (select v::uuid from t_m where k = 'mm')), '1 + 2 Strafkarten');
reset role;
-- Testmanipulationen ausgleichen: neu geben
select mm_deal((select v::uuid from t_m where k = 'mm'), (select turn from matches where id = (select v::uuid from t_m where k = 'mm')));
select t_assert(t_mm_cards((select v::uuid from t_m where k = 'mm')) = 32, '32 Karten nach Neugeben');
-- Komplettes Spiel bis 100 Punkte
do $$
declare g uuid := (select v::uuid from t_m where k = 'mm'); cur uuid; i int := 0; st jsonb; hand jsonb; c int; top int; ok boolean; played boolean; r jsonb;
begin
  loop
    select turn, state into cur, st from matches where id = g;
    exit when (select status from matches where id = g) <> 'playing';
    i := i + 1; if i > 6000 then raise exception 'Endlosschleife'; end if;
    perform t_assert(t_mm_cards(g) = 32, 'immer 32 Karten, Zug ' || i);
    perform t_assert((select (st->>'pile')::int = jsonb_array_length(data->'discard') and (st->>'stock')::int = jsonb_array_length(data->'deck') from match_hidden where match_id = g), 'Stapeldicke stimmt, Zug ' || i);
    select data->'hand' into hand from match_private where match_id = g and user_id = cur;
    top := (st->>'top')::int; played := false;
    for c in select x::text::int from jsonb_array_elements(hand) x loop
      ok := case when (st->>'pending7')::int > 0 then c % 8 = 0
                 when c % 8 = 4 then true
                 when st->>'wish' is not null then c / 8 = (st->>'wish')::int
                 else c / 8 = top / 8 or c % 8 = top % 8 end;
      if ok then
        perform set_config('request.jwt.claim.sub', cur::text, true); execute 'set local role authenticated';
        r := maumau_play(g, c, 0, jsonb_array_length(hand) = 2);
        perform t_assert(not coalesce((r->>'penalty')::boolean, false), 'Mau gesagt → keine Strafe');
        execute 'reset role'; played := true; exit;
      end if;
    end loop;
    if not played then
      perform set_config('request.jwt.claim.sub', cur::text, true); execute 'set local role authenticated';
      r := maumau_draw(g);
      if not coalesce((r->>'passed')::boolean, false) then perform maumau_pass(g); end if;
      execute 'reset role';
    end if;
  end loop;
end $$;
select t_assert((select status = 'finished' and array_length(winners, 1) >= 1 from matches where id = (select v::uuid from t_m where k = 'mm')), 'Mau-Mau beendet');
select t_assert((select exists (select 1 from jsonb_each_text(state->'points') where value::int >= 100) from matches where id = (select v::uuid from t_m where k = 'mm')), 'bis 100 Punkte');
select t_assert((select (state->>'round')::int > 1 from matches where id = (select v::uuid from t_m where k = 'mm')), 'mehrere Runden');
-- Einzelrunde + Zeitablauf
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);
insert into t_m values ('mm2', match_create('maumau', 'live', '{"rounds":"single"}', array['00000000-0000-0000-0000-0000000000f3']::uuid[]));
reset role;
update matches set deadline = now() - interval '1 second' where id = (select v::uuid from t_m where k = 'mm2');
insert into t_m values ('mm2t', (select turn::text from matches where id = (select v::uuid from t_m where k = 'mm2')));
set role authenticated;
select match_tick((select v::uuid from t_m where k = 'mm2'));
reset role;
select t_assert((select turn::text <> (select v from t_m where k = 'mm2t') from matches where id = (select v::uuid from t_m where k = 'mm2')), 'Zeitablauf: gezogen + weiter');
select t_assert(t_mm_cards((select v::uuid from t_m where k = 'mm2')) = 32, '32 Karten nach Zeitablauf');

-- ════════ ✍️ Stadt-Land-Fluss ════════
reset role;
select t_assert(slf_norm(' Bad Tölz ') = slf_norm('bad toelz') and slf_first('Österreich') = 'o', 'Normalisierung & Umlaute');
select t_assert(slf_cats('["  Dinge  im   Bad ","","stadt","Stadt",5,"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"]') = '["Dinge im Bad","stadt","xxxxxxxxxxxxxxxxxxxxxxxx"]', 'eigene Kategorien aufgeräumt');
select t_assert(jsonb_array_length(slf_cats((select jsonb_agg('K' || i) from generate_series(1, 12) i))) = 8 and slf_cats('["A","a"," "]')->>0 = 'Stadt' and slf_cats('{"a":1}')->>0 = 'Stadt' and slf_cats(null)->>0 = 'Stadt', 'höchstens 8, sonst Standard');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
insert into t_m values ('sl', match_create('slf', 'live', '{"cats":["Stadt","Land","Fluss","Name","Tier"],"rounds":3,"time":60}', array['00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f3']::uuid[]));
select t_assert((select state->>'phase' = 'answer' and length(state->>'letter') = 1 and deadline is not null from matches where id = (select v::uuid from t_m where k = 'sl')), 'Runde 1 läuft');
reset role;
-- Buchstabe festlegen für planbare Antworten
update matches set state = state || '{"letter":"B","used":["B"]}' where id = (select v::uuid from t_m where k = 'sl');
set role authenticated;
-- f1: Berlin, Belgien, Bode, Bernd, Bär  | f2: berlin (gleich), Brasilien, Bode, Bob, Esel (falscher Buchstabe) | f3: Bonn, Belgien, (leer), Bert, Biber
select slf_save((select v::uuid from t_m where k = 'sl'), '{"Stadt":"Berlin","Land":"Belgien","Fluss":"Bode","Name":"Bernd","Tier":"Bär"}', false);
select t_assert((select count(*) from matches where id = (select v::uuid from t_m where k = 'sl') and state->>'reveal' is null) = 1, 'Antworten noch geheim');
select slf_save((select v::uuid from t_m where k = 'sl'), '{}', true); -- Stopp!
select t_assert((select deadline <= now() + interval '11 seconds' and state->>'stopper' = '00000000-0000-0000-0000-0000000000f1' from matches where id = (select v::uuid from t_m where k = 'sl')), 'Stopp: noch 10 s');
select t_expect_error($$select slf_save((select v::uuid from t_m where k = 'sl'), '{}', true)$$, 'schon fertig');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);
select t_assert((select count(*) = 0 from match_private where user_id <> auth.uid()), 'fremde Antworten unsichtbar');
select slf_save((select v::uuid from t_m where k = 'sl'), '{"Stadt":"berlin","Land":"Brasilien","Fluss":"Bode","Name":"Bob","Tier":"Esel"}', true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f3', false);
select slf_save((select v::uuid from t_m where k = 'sl'), '{"Stadt":"Bonn","Land":"Belgien","Fluss":"","Name":"Bert","Tier":"Biber"}', true);
select t_assert((select state->>'phase' = 'review' and jsonb_typeof(state->'reveal') = 'object' from matches where id = (select v::uuid from t_m where k = 'sl')), 'alle fertig → Auflösung');
-- f3 und f2 zweifeln „Bert“? Nein: f1 und f2 zweifeln f3s „Biber“ an (Mehrheit 2 von 2)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
select t_expect_error($$select slf_vote((select v::uuid from t_m where k = 'sl'), auth.uid(), 'Stadt', true)$$, 'Eigene');
select slf_vote((select v::uuid from t_m where k = 'sl'), '00000000-0000-0000-0000-0000000000f3', 'Tier', true);
select slf_ready((select v::uuid from t_m where k = 'sl'));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);
select slf_vote((select v::uuid from t_m where k = 'sl'), '00000000-0000-0000-0000-0000000000f3', 'Tier', true);
select slf_ready((select v::uuid from t_m where k = 'sl'));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f3', false);
select slf_ready((select v::uuid from t_m where k = 'sl'));
reset role;
-- Punkte prüfen
-- Stadt: Berlin/berlin doppelt (5,5), Bonn (10)  | Land: Belgien doppelt (5,5), Brasilien 10 | Fluss: Bode doppelt (5,5), f3 leer 0
-- Name: Bernd 10, Bob 10, Bert 10 | Tier: Bär einzig gültig (Esel falscher Buchstabe, Biber abgelehnt) → 20, 0, 0
select t_assert((select state->'history'->0->'points' = '{
  "00000000-0000-0000-0000-0000000000f1": {"Stadt":5,"Land":5,"Fluss":5,"Name":10,"Tier":20},
  "00000000-0000-0000-0000-0000000000f2": {"Stadt":5,"Land":10,"Fluss":5,"Name":10,"Tier":0},
  "00000000-0000-0000-0000-0000000000f3": {"Stadt":10,"Land":5,"Fluss":0,"Name":10,"Tier":0}}'::jsonb
  from matches where id = (select v::uuid from t_m where k = 'sl')), 'Punkte 20/10/5/0 korrekt');
select t_assert((select (state->'totals'->>'00000000-0000-0000-0000-0000000000f1')::int = 45 and (state->>'round')::int = 2 and state->>'letter' <> 'B' from matches where id = (select v::uuid from t_m where k = 'sl')), 'Summe & Runde 2 mit neuem Buchstaben');
-- Restliche Runden per Zeitablauf
do $$
declare g uuid := (select v::uuid from t_m where k = 'sl'); i int;
begin
  for i in 1..10 loop
    exit when (select status from matches where id = g) <> 'playing';
    update matches set deadline = now() - interval '1 second' where id = g;
    perform slf_timeout(g);
  end loop;
end $$;
select t_assert((select status = 'finished' and jsonb_array_length(state->'history') = 3 and array_length(winners, 1) >= 1 from matches where id = (select v::uuid from t_m where k = 'sl')), 'SLF nach 3 Runden beendet');
select t_assert((select jsonb_array_length(state->'used') = 3 and (select count(distinct x) from jsonb_array_elements_text(state->'used') x) = 3 from matches where id = (select v::uuid from t_m where k = 'sl')), 'kein Buchstabe doppelt');
