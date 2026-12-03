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
