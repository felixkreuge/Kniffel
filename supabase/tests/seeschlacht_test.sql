-- Seeschlacht (Migration 0039): gleichzeitige Salven, Geister, Aufgeben, Zeit, Aufdecken am Ende
\set QUIET on
create temp table t_sea(k text primary key, g uuid); grant all on t_sea to public;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
insert into t_sea values ('a', match_create('ships', 'live', '{"multi":true,"specials":true,"again":true,"salvo":true}', array['00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f3']::uuid[], null, 50));
do $$
declare g uuid := (select t_sea.g from t_sea where k = 'a'); a text := '00000000-0000-0000-0000-0000000000f1'; b text := '00000000-0000-0000-0000-0000000000f2'; c text := '00000000-0000-0000-0000-0000000000f3';
  m matches; n int; coins0 int;
  s jsonb; x text;
begin
  select * into m from matches where id = g;
  perform t_assert((m.settings->>'multi')::boolean and not (m.settings->>'again')::boolean and not (m.settings->>'salvo')::boolean and m.pot = 150, 'Regeln der Seeschlacht');
  foreach x in array array[a, b, c] loop perform match_as(x); perform ships_place(g, t_fleet()); end loop;
  select * into m from matches where id = g;
  perform t_assert(m.state->>'phase' = 'battle' and (m.state->>'round')::int = 1 and m.turn is null and m.deadline is not null, 'los geht es');
  perform match_as(a);
  s := jsonb_build_array(jsonb_build_object('to', b, 'kind', 'shot', 'cell', 0));
  perform t_expect_error(format('select ships_shoot(%L, 0)', g), 'nicht dran');
  perform t_expect_error(format('select ships_salvo(%L, 2, %L)', g, s), 'schon vorbei');
  perform t_expect_error(format('select ships_salvo(%L, 1, %L)', g, '[]'), 'Ungültige Salve');
  perform t_expect_error(format('select ships_salvo(%L, 1, %L)', g, s || s), 'Zweimal');
  perform t_expect_error(format('select ships_salvo(%L, 1, %L)', g, s || s || s || s), 'Ungültige Salve');
  perform t_expect_error(format('select ships_salvo(%L, 1, %L)', g, replace(s::text, b, a)), 'Ungültiges Ziel');
  perform t_expect_error(format('select ships_salvo(%L, 1, %L)', g, replace(s::text, '"cell": 0', '"cell": 100')), 'Ungültiges Feld');
  perform t_expect_error(format('select ships_salvo(%L, 1, %L)', g, replace(s::text, '"shot"', '"atom"')), 'Unbekanntes Extra');
  -- A: Schuss B0, Aufklärer C um 11, Torpedo B Reihe 2. B: Bombe auf C 10 (0, 10, 11, 20), C: dasselbe Feld B0
  perform ships_salvo(g, 1, s || jsonb_build_array(jsonb_build_object('to', c, 'kind', 'radar', 'cell', 11), jsonb_build_object('to', b, 'kind', 'torpedo', 'cell', 29)));
  perform t_expect_error(format('select ships_salvo(%L, 1, %L)', g, s), 'schon geladen');
  select * into m from matches where id = g;
  perform t_assert(m.state->'locked' = jsonb_build_object(a, true) and m.state::text not like '%torpedo%', 'Salve bleibt geheim');
  perform match_as(b); perform ships_salvo(g, 1, jsonb_build_array(jsonb_build_object('to', c, 'kind', 'bomb', 'cell', 10)));
  perform match_as(c); perform ships_salvo(g, 1, s);
  select * into m from matches where id = g;
  perform t_assert((m.state->>'round')::int = 2 and m.state->'locked' = '{}' and m.state->'fields'->b = '[[0, "hit"], [20, "hit"]]', 'Salven schlagen gemeinsam ein');
  perform t_assert(m.state->'fields'->c = '[[0, "hit"], [10, "miss"], [11, "miss"], [20, "hit"]]', 'Bombe');
  perform t_assert(jsonb_array_length(m.state->'last'->'salvos') = 4 and m.state->'last'->'fresh' = jsonb_build_object(b, 2, c, 4) and (m.state->'last')::text not like '%radar%', 'Rückblick ohne Aufklärer');
  perform t_assert((select data->'scans' = jsonb_build_array(jsonb_build_array(c, 11, 6, 1)) and not data ? 'salvo' from match_private where match_id = g and user_id = a::uuid), 'Aufklärer nur für A');
  perform t_assert((select score from match_players where match_id = g and user_id = a::uuid) = 2, 'Treffer gezählt');
  perform match_as(a);
  perform t_expect_error(format('select ships_salvo(%L, 2, %L)', g, s), 'schon hingeschossen');
  perform t_expect_error(format('select ships_salvo(%L, 2, %L)', g, replace(replace(s::text, '"shot"', '"torpedo"'), '"cell": 0', '"cell": 44')), 'schon benutzt');
  -- Zeit um: nur einmal auflösen, wer fehlt, schießt automatisch
  perform match_tick(g); perform t_assert((select (state->>'round')::int from matches where id = g) = 2, 'Frist läuft noch');
  update matches set deadline = now() - interval '1 second' where id = g; perform match_tick(g); perform match_tick(g);
  select * into m from matches where id = g;
  perform t_assert((m.state->>'round')::int = 3 and jsonb_array_length(m.state->'last'->'salvos') = 9 and (m.state->'miss'->>a)::int = 1, 'Zeit um');
  update matches set deadline = now() - interval '1 second' where id = g; perform match_tick(g);
  perform t_assert((select state->'away' from matches where id = g) = jsonb_build_object(a, true, b, true, c, true), 'zweimal verpasst: keiner wartet mehr');
  -- C fast versenkt: nur noch Feld 81 fehlt. A trifft, B trifft dasselbe Feld → beiden gutgeschrieben, C raus
  update matches set state = state || jsonb_build_object('away', '{}'::jsonb, 'sunk', jsonb_build_object(c, '["5:0:0:h","4:0:2:h","3:0:4:h","3:0:6:h"]'::jsonb),
    'fields', jsonb_build_object(c, (select jsonb_agg(jsonb_build_array(z, 'hit')) from jsonb_array_elements(t_fleet()) q, unnest(ships_cells(q)) z where z <> 81))) where id = g;
  s := jsonb_build_array(jsonb_build_object('to', c, 'kind', 'shot', 'cell', 81));
  perform match_as(a); perform ships_salvo(g, 4, s); perform match_as(b); perform ships_salvo(g, 4, s);
  perform match_as(c); perform ships_salvo(g, 4, replace(s::text, c, a)::jsonb);
  select * into m from matches where id = g;
  perform t_assert(m.status = 'playing' and m.state->'out' = jsonb_build_object(c, 4) and m.state->'last'->'out' = jsonb_build_array(c), 'C versenkt, Runde zählt noch');
  perform t_assert((select count(*) from jsonb_array_elements(m.state->'last'->'salvos') v where v->'sunk' = '[2]') = 2, 'beiden gutgeschrieben');
  perform t_assert(not m.state ? 'fleets', 'Flotten noch geheim');
  -- Geist: genau ein Schuss, keine Extras; A und B sind noch Ziele, C nicht mehr
  perform t_expect_error(format('select ships_salvo(%L, 5, %L)', g, jsonb_build_array(jsonb_build_object('to', a, 'kind', 'shot', 'cell', 50), jsonb_build_object('to', a, 'kind', 'shot', 'cell', 51))), 'Ungültige Salve');
  perform t_expect_error(format('select ships_salvo(%L, 5, %L)', g, jsonb_build_array(jsonb_build_object('to', a, 'kind', 'bomb', 'cell', 50))), 'Geisterschiffe');
  perform match_as(a); perform t_expect_error(format('select ships_salvo(%L, 5, %L)', g, s), 'Ungültiges Ziel');
  perform ships_salvo(g, 5, jsonb_build_array(jsonb_build_object('to', b, 'kind', 'shot', 'cell', 99)));
  perform match_as(b); perform ships_salvo(g, 5, jsonb_build_array(jsonb_build_object('to', a, 'kind', 'shot', 'cell', 99)));
  perform t_assert((select (state->>'round')::int from matches where id = g) = 5, 'live wartet auf den Geist');
  -- Geist geht: zählt nicht als Aufgeben, Runde läuft weiter
  perform match_as(c); perform match_leave(g);
  select * into m from matches where id = g;
  perform t_assert(m.status = 'playing' and (m.state->>'round')::int = 6 and not (select forfeited from match_players where match_id = g and user_id = c::uuid), 'Geist geht');
  -- B gibt auf → A gewinnt den Pott, alle Flotten offen, C bekommt den Trostpreis
  select coins into coins0 from profiles where id = a::uuid;
  perform match_as(b); perform match_leave(g);
  select * into m from matches where id = g;
  perform t_assert(m.status = 'finished' and m.winners = array[a::uuid] and m.state->>'phase' = 'over' and (select count(*) from jsonb_object_keys(m.state->'fleets')) = 3, 'A gewinnt, Flotten offen');
  perform t_assert((select coins from profiles where id = a::uuid) >= coins0 + 150 + 55 and (select (reward->>'coins')::int from match_players where match_id = g and user_id = c::uuid) = 10, 'Pott und Prämien');
end $$;
-- Gleichzeitig untergegangen: geteilter Sieg
insert into t_sea select 'b', match_create('ships', 'async', '{"multi":true}', array['00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000f3']::uuid[], null, 30) from (select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false)) q;
do $$
declare g uuid := (select t_sea.g from t_sea where k = 'b'); a text := '00000000-0000-0000-0000-0000000000f1'; b text := '00000000-0000-0000-0000-0000000000f2'; c text := '00000000-0000-0000-0000-0000000000f3'; m matches; almost jsonb; x text;
begin
  perform match_as(a); perform ships_place(g, t_fleet()); perform match_as(b); perform ships_place(g, t_fleet());
  -- C gibt beim Aufstellen auf: die beiden anderen fangen an
  perform match_as(c); perform match_leave(g); select * into m from matches where id = g;
  perform t_assert(m.state->>'phase' = 'battle' and m.state->'out' ? c and m.deadline is null, 'Aufgeben beim Aufstellen');
  select jsonb_agg(jsonb_build_array(z, 'hit')) into almost from jsonb_array_elements(t_fleet()) q, unnest(ships_cells(q)) z where z <> 81;
  update matches set state = state || jsonb_build_object('sunk', jsonb_build_object(a, '["5:0:0:h","4:0:2:h","3:0:4:h","3:0:6:h"]'::jsonb, b, '["5:0:0:h","4:0:2:h","3:0:4:h","3:0:6:h"]'::jsonb), 'fields', jsonb_build_object(a, almost, b, almost)) where id = g;
  perform match_as(a); perform ships_salvo(g, 1, jsonb_build_array(jsonb_build_object('to', b, 'kind', 'shot', 'cell', 81)));
  perform match_as(b); perform ships_salvo(g, 1, jsonb_build_array(jsonb_build_object('to', a, 'kind', 'shot', 'cell', 81)));
  select * into m from matches where id = g;
  perform t_assert(m.status = 'finished' and m.winners @> array[a::uuid, b::uuid] and array_length(m.winners, 1) = 2, 'geteilter Sieg');
  perform t_assert((select (reward->>'pot')::int from match_players where match_id = g and user_id = a::uuid) = 45, 'Pott geteilt');
end $$;
-- Duell: auch beim Aufgeben werden beide Flotten aufgedeckt
do $$
declare g uuid; m matches; a text := '00000000-0000-0000-0000-0000000000f1'; b text := '00000000-0000-0000-0000-0000000000f2';
begin
  perform match_as(a); g := match_create('ships', 'live', '{}', array[b]::uuid[]);
  perform ships_place(g, t_fleet()); perform match_as(b); perform ships_place(g, t_fleet()); perform match_leave(g);
  select * into m from matches where id = g;
  perform t_assert(m.status = 'finished' and m.state->'fleets'->a = t_fleet() and m.state->'fleets'->b = t_fleet() and not m.settings ? 'multi', 'Duell: Flotten offen nach Aufgeben');
end $$;
select t_assert(not has_function_privilege('authenticated', 'public.ships_resolve(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.ships_auto_salvo(uuid,uuid,boolean)', 'execute')
  and not has_function_privilege('anon', 'public.ships_salvo(uuid,int,jsonb)', 'execute') and has_function_privilege('authenticated', 'public.ships_salvo(uuid,int,jsonb)', 'execute'), 'Rechte Seeschlacht');
