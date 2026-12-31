-- Extras bei Schiffe versenken (Migration 0026). Flotte t_fleet(): waagerecht ab x = 0 in den Reihen 0, 2, 4, 6, 8
\set QUIET on
create temp table t_x as select match_create('ships', 'async', '{"specials":true}', array['00000000-0000-0000-0000-0000000000f2']::uuid[]) g
  from (select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false)) a;
do $$
declare g uuid := (select t_x.g from t_x); a uuid := '00000000-0000-0000-0000-0000000000f1'; b uuid := '00000000-0000-0000-0000-0000000000f2'; r jsonb; m matches;
  f jsonb := '[{"len":5,"x":4,"y":0,"dir":"h"},{"len":4,"x":0,"y":2,"dir":"h"},{"len":3,"x":0,"y":4,"dir":"h"},{"len":3,"x":0,"y":6,"dir":"h"},{"len":2,"x":0,"y":8,"dir":"h"}]';
begin
  perform match_as(a::text); perform ships_place(g, f); perform match_as(b::text); perform ships_place(g, f);
  update matches set turn = a where id = g;
  perform t_expect_error(format('select ships_special(%L, %L, 0)', g, 'bomb'), 'nicht dran');
  perform match_as(a::text);
  perform t_expect_error(format('select ships_special(%L, %L, 0)', g, 'atom'), 'Unbekanntes Extra');
  perform t_expect_error(format('select ships_special(%L, %L, 100)', g, 'bomb'), 'Ungültiges Feld');
  -- Aufklärer um Feld 11: Reihe 2, Felder 20 21 22 → 3 Teile; danach weiter dran, nichts beschossen
  r := ships_special(g, 'radar', 11); select * into m from matches where id = g;
  perform t_assert((r->>'found')::int = 3 and m.turn = a and m.state->'shots'->(a::text) is null and m.state->'scans'->(a::text) = '[[11, 3]]', 'Aufklärer');
  perform t_expect_error(format('select ships_special(%L, %L, 0)', g, 'radar'), 'schon benutzt');
  -- Torpedo in Reihe 0: 4× Wasser, dann Treffer bei Feld 4
  r := ships_special(g, 'torpedo', 7); select * into m from matches where id = g;
  perform t_assert(r->'cells' = '[0,1,2,3,4]' and r->>'result' = 'hit' and m.turn = a and m.state->'last'->>'kind' = 'torpedo', 'Torpedo bis zum ersten Schiff');
  -- Bombe auf 91: Felder 81 (Treffer), 90, 91, 92 → oben zählt, unten abgeschnitten
  r := ships_special(g, 'bomb', 91); select * into m from matches where id = g;
  perform t_assert(r->'cells' = '[81,90,91,92]' and (r->>'hits')::int = 1 and m.turn = a, 'Bombe am Rand');
  r := ships_shoot(g, 80); perform t_assert(r->>'result' = 'sunk' and r->>'sunk' = '2:0:8:h', 'versenkt nach Bombe');
  r := ships_shoot(g, 99); select * into m from matches where id = g;
  perform t_assert(r->>'result' = 'miss' and m.turn = b and (m.state->'last'->>'n')::int = 5, 'daneben → Gegner');
  -- Torpedo ohne Schiff in der Reihe: alles Wasser, Zug vorbei
  perform match_as(b::text);
  r := ships_special(g, 'torpedo', 15); select * into m from matches where id = g;
  perform t_assert(jsonb_array_length(r->'cells') = 10 and r->>'result' = 'miss' and m.turn = a, 'Torpedo ins Leere');
  -- Partien ohne Extras
  update matches set settings = settings || '{"specials":false}' where id = g; perform match_as(a::text);
  perform t_expect_error(format('select ships_special(%L, %L, 0)', g, 'bomb'), 'Extras sind');
  update matches set status = 'aborted' where id = g;
end $$;
select t_assert(not has_function_privilege('authenticated', 'public.ships_hit(uuid,uuid,int,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ships_end(uuid,uuid,text,jsonb,boolean)', 'execute')
  and not has_function_privilege('anon', 'public.ships_special(uuid,text,int)', 'execute'), 'Rechte der neuen Funktionen');
