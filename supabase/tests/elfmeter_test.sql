-- Elfmeterschießen: Ablauf, Auszahlung, Wiederholung, Rechte, Quote
\set QUIET on
\set A '''00000000-0000-0000-0000-00000000e1f1'''
\set B '''00000000-0000-0000-0000-00000000e1f2'''
reset role;
insert into auth.users(id, email, raw_user_meta_data) values (:A, 'elfa@x', '{"username":"ElfA"}'), (:B, 'elfb@x', '{"username":"ElfB"}');
update profiles set coins = 1000000 where id in (:A, :B);
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
select t_expect_error($$select penalty_rules()$$, 'permission denied');
select t_expect_error($$select * from casino_sessions$$, 'permission denied');
do $$ declare r jsonb; q jsonb; id uuid; i int; n int; c0 int; m numeric; goals int := 0; losses int := 0; cashed int := 0; other jsonb;
begin
  -- Ohne Tor kein Aussteigen, falsche Schüsse abgelehnt
  r := penalty_start(100); id := (r->>'id')::uuid;
  perform t_expect_error(format('select penalty_cashout(%L)', id), 'reinmachen');
  perform t_expect_error(format('select penalty_shoot(%L, 3, 1)', id), 'Unbekannter Schuss');
  perform t_expect_error(format('select penalty_shoot(%L, null, 1)', id), 'Unbekannter Schuss');
  perform t_expect_error(format('select penalty_shoot(%L, 0, 2)', id), 'passt nicht');
  perform t_expect_error(format('select penalty_shoot(%L, 0, null)', id), 'passt nicht');
  perform t_assert((penalty_open()->'round'->>'id')::uuid = id, 'offene Runde kommt zurück');
  for i in 1..400 loop
    r := penalty_start(100); id := (r->>'id')::uuid; c0 := (r->>'coins')::int - coalesce((r->>'jackpot')::int, 0) * 0; n := 0;
    perform t_assert(r->>'status' = 'open' and (r->>'goals')::int = 0, 'frische Runde');
    loop
      n := n + 1; r := penalty_shoot(id, i % 3, n); q := penalty_shoot(id, i % 3, n);
      perform t_assert(q->'last' = r->'last' and q->'goals' = r->'goals' and q->'status' = r->'status', 'Wiederholung würfelt nicht neu');
      if r->>'status' = 'lost' then
        losses := losses + 1; perform t_assert((r->>'payout')::int = 0 and (r->>'coins')::int = c0 and (q->>'coins')::int = c0 and r->'last'->>'result' <> 'goal', 'verloren = nur Einsatz weg');
        perform t_expect_error(format('select penalty_cashout(%L)', id), 'nicht offen'); exit;
      end if;
      goals := goals + 1; m := round(0.99 / power((array[0.8, 0.65, 0.45])[i % 3 + 1], n), 2);
      perform t_assert(abs((r->>'mult')::numeric - m) < 0.02 and (r->>'worth')::int = floor(100 * (r->>'mult')::numeric), 'Faktor stimmt');
      if r->>'status' = 'cashed' then perform t_assert((r->>'mult')::numeric >= 500, 'Deckel'); exit; end if;
      if n >= 3 then r := penalty_cashout(id); cashed := cashed + 1; perform t_assert((r->>'coins')::int = c0 + (r->>'payout')::int and (r->>'payout')::int = (r->>'worth')::int, 'ausgezahlt'); perform t_expect_error(format('select penalty_cashout(%L)', id), 'nicht offen'); exit; end if;
    end loop;
  end loop;
  perform t_assert(goals > 200 and losses > 150 and cashed > 50, format('Mischung %s/%s/%s', goals, losses, cashed));
  perform t_assert((penalty_open()->>'best')::int >= 3 and penalty_open()->'top'->>'name' = 'ElfA', 'Rekord');
  -- Neuer Anpfiff mit offener Runde: ohne Tor Einsatz zurück
  r := penalty_start(100); c0 := (r->>'coins')::int; r := penalty_start(100); perform t_assert((r->>'coins')::int = c0, 'Einsatz zurück');
end $$;
-- Fremde Runde
select id as rid from (select (penalty_open()->'round'->>'id') id) x \gset
select set_config('request.jwt.claim.sub', :B, false);
select t_expect_error(format('select penalty_shoot(%L, 0, 1)', :'rid'), 'nicht offen');
select t_expect_error(format('select penalty_cashout(%L)', :'rid'), 'nicht offen');
select t_expect_error('select penalty_start(0)', 'Mindesteinsatz');
-- Ausrüsten nur, was man hat
select t_expect_error($$update profiles set gear = '{"trikot":"gold"}' where id = '00000000-0000-0000-0000-00000000e1f2'$$, 'nicht freigeschaltet');
update profiles set gear = '{"trikot":"heim","ball":"flutlicht","jubel":"arme"}' where id = :B;
reset role;
-- Trefferquoten je Härte (je 4000 Schüsse, Toleranz über 5 Standardabweichungen)
do $$ declare k int; i int; g int; s casino_sessions; r jsonb; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000e1f2', false);
  for k in 0..2 loop g := 0; for i in 1..4000 loop
    insert into casino_sessions(user_id, game, bet, state) values ('00000000-0000-0000-0000-00000000e1f2', 'penalty', 1, '{"goals":0,"shots":0,"mult":1}') returning * into s;
    r := penalty_shoot(s.id, k, 1); if r->'last'->>'result' = 'goal' then g := g + 1; end if; end loop;
    perform t_assert(abs(g / 4000.0 - (array[.8, .65, .45])[k + 1]) < .04, format('Quote %s: %s', k, g / 4000.0)); end loop;
end $$;
delete from auth.users where id in (:A, :B);
