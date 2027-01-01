-- Jackpot füllt sich aus Verlusten, Kniffel-Boni
\set QUIET on
\set A '''00000000-0000-0000-0000-00000000c0a1'''
reset role;
insert into auth.users(id, email, raw_user_meta_data) values (:A, 'ca@x', '{"username":"CoinA"}');
update casino_jackpot set pot = 1000;
create function t_log(a int, r text default 'casino:slots') returns int language sql as $$
  insert into coin_log(user_id, amount, reason) values ('00000000-0000-0000-0000-00000000c0a1', a, r); select pot from casino_jackpot $$;
select t_log(-300); select t_assert((select pot from casino_jackpot) = 1300, 'Verlust geht in den Topf');
select t_log(500); select t_assert((select pot from casino_jackpot) = 1300, 'Gewinn nimmt nichts raus');
select t_log(-200); select t_assert((select pot from casino_jackpot) = 1300, 'nur Gewinn zurückverspielt');
select t_log(-400); select t_assert((select pot from casino_jackpot) = 1400, 'ab da wieder Verlust');
select t_log(-999, 'casino:duel'); select t_log(-999, 'shop'); select t_assert((select pot from casino_jackpot) = 1400, 'Duell und Shop zählen nicht');
update casino_day set day = day - 1, plus = 5000; select t_log(-50); select t_assert((select pot from casino_jackpot) = 1450, 'neuer Tag fängt bei null an');
-- Knacken: bei 300.000 Einsatz sicher
update profiles set coins = 0 where id = :A;
select t_assert(jackpot_tick(:A, 300000, 'x') = 1450, 'geknackt');
select t_assert((select pot from casino_jackpot) = 0, 'wieder bei 0');
select t_assert((select coins from profiles where id = :A) = 1450, 'Gewinn gutgeschrieben');
update casino_jackpot set pot = 700;
select t_assert(jackpot_tick(:A, 300000, 'x') = 0 and (select pot from casino_jackpot) = 700, 'nur einmal am Tag, Topf bleibt');
update jackpot_wins set created_at = now() - interval '1 day' where user_id = :A;
select t_assert(jackpot_tick(:A, 300000, 'x') = 700, 'am nächsten Tag wieder');
update jackpot_wins set created_at = now() - interval '2 days' where user_id = :A;
select t_assert(jackpot_tick(:A, 300000, 'x') = 0 and (select count(*) from jackpot_wins where user_id = :A) = 2, 'leerer Topf: nichts zu knacken');
select t_log(-9000); select t_assert((select pot from casino_jackpot) = 5000, 'höchstens 5.000, Rest an die Bank');
-- Erstattete Runde gibt keinen zweiten Versuch (Einsatz 10.000 = 3,3 %: ohne Sperre bei 400 Starten praktisch sicher ein Treffer)
update profiles set coins = 20000 where id = :A; delete from jackpot_wins;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ declare i int; n int; begin
  perform mines_start(1, 3); perform hilo_start(1);
  for i in 1..400 loop perform mines_start(5000, 3); perform hilo_start(5000); end loop;
end $$;
select t_assert((select count(*) from jackpot_wins) = 0, 'keine Gratis-Versuche');
select t_expect_error($$select * from casino_day$$, 'permission denied');
select t_expect_error($$select kniffel_reward('{}', '{}', 0, 0, 2, true, false, false)$$, 'permission denied');
reset role;
-- Coins: 5er
create function t_rw(r jsonb, s jsonb, x int, t int, np int, w boolean, d boolean, solo boolean) returns int language sql as $$ select (kniffel_reward(r, s, x, t, np, w, d, solo)->>'coins')::int $$;
\set F '''{"ones":3,"twos":6,"threes":9,"fours":12,"fives":15,"sixes":18,"threeKind":20,"fourKind":20,"fullHouse":25,"smallStraight":30,"largeStraight":40,"chance":20,"kniffel":50}'''
select t_assert(t_rw('{"xb":50}', :F, 50, 303, 3, true, false, false) = 25 + 30 + 70 + 100 + 15 + 50, '5er mit allem');
select t_assert(t_rw('{"xb":50}', :F::jsonb || '{"kniffel":0,"ones":2}', 0, 200, 2, false, false, false) = 45, '5er verloren');
select t_assert(t_rw('{"xb":50}', :F::jsonb || '{"kniffel":0,"ones":2}', 0, 200, 2, false, true, false) = 65, 'unentschieden');
select t_assert(t_rw('{"xb":50}', :F, 0, 303, 1, false, true, true) = 30 + 50 + 15 + 50, 'Solo ohne Grundbetrag');
-- 6er
select t_assert(t_rw('{"variant":"six","v":5}', (select jsonb_object_agg(k, 15) from unnest(kniffel_cats('{"variant":"six","v":5}')) k), 0, 600, 2, true, false, false) = 50 + 60 + 100 + 75 + 25 + 30 + 100, '6er mit allem');
select t_assert(t_rw('{"variant":"six","v":5}', '{"ones":3}', 0, 600, 2, true, false, false) > 1.5 * t_rw('{}', '{"ones":3}', 0, 240, 2, true, false, false), '6er bringt deutlich mehr');

-- Kniffel gegen Kalle: läuft auf dem Server, bringt Coins und zählt als Solo
reset role;
\set B '''00000000-0000-0000-0000-00000000c0b2'''
insert into auth.users(id, email, raw_user_meta_data) values (:B, 'cb@x', '{"username":"CoinB"}');
create function t_kalle(p_rules jsonb, p_gewinnt boolean) returns uuid language plpgsql as $$
declare me uuid := '00000000-0000-0000-0000-00000000c0b2'; g uuid; gr games; i int := 0; alt int[]; h boolean[];
begin
  perform set_config('request.jwt.claim.sub', me::text, false);
  g := kniffel_bot_create(p_rules);
  if p_gewinnt then update game_players set kniffel_bonus = 300 where game_id = g and user_id = me; end if;
  perform t_assert(kniffel_bot_step(g) = 'idle', 'erst der Mensch');
  loop
    select * into gr from games where id = g; exit when gr.status <> 'playing'; i := i + 1;
    if i > 400 then raise exception 'Kalle hängt'; end if;
    if gr.current_player = me then
      if gr.roll_no = 0 then perform roll_dice(g);
      else if p_gewinnt then update games set dice = case when cardinality(dice) = 6 then '{6,6,6,6,6,6}'::int[] else '{6,6,6,6,6}' end where id = g; end if;
        perform score_category(g, kniffel_bot_pick(gr.rules, (select dice from games where id = g), (select scores from game_players where game_id = g and user_id = me))); end if;
    else
      if i < 8 then perform t_assert(kniffel_bot_step(g) = 'wait', 'nicht hetzen'); end if;
      update games set updated_at = now() - interval '1 minute' where id = g returning dice into alt;
      perform t_assert(kniffel_bot_step(g) = 'acted' and auth.uid() = me, 'Kalle zieht, danach bin ich wieder ich');
      -- Gehaltenes behält Platz und Zahl
      select * into gr from games where id = g;
      if gr.roll_no > 1 then perform t_assert((select bool_and(not gr.held[k] or gr.dice[k] = alt[k]) from generate_subscripts(alt, 1) k), 'Kalle hält richtig'); end if;
    end if;
  end loop;
  return g;
end $$;
do $$ declare me uuid := '00000000-0000-0000-0000-00000000c0b2'; g uuid; g2 uuid; r jsonb; c0 int; v text; begin
  foreach v in array array['{}', '{"variant":"six","v":5}'] loop
    select coins into c0 from profiles where id = me;
    g := t_kalle(v::jsonb, true); select reward into r from game_players where game_id = g and user_id = me;
    perform t_assert((select winner = me and status = 'finished' from games where id = g), 'gewonnen');
    perform t_assert(r->'parts' @> (case when v = '{}' then '[{"k":"play","n":10},{"k":"win","n":25}]' else '[{"k":"play","n":20},{"k":"win","n":50}]' end)::jsonb
      and (r->>'coins')::int = (select sum((x->>'n')::int) from jsonb_array_elements(r->'parts') x), 'Sieg gegen Kalle bringt Coins: ' || r::text);
    perform t_assert((select coins from profiles where id = me) = c0 + (r->>'coins')::int + (r->>'levelBonus')::int, 'auch gutgeschrieben');
  end loop;
  perform t_assert((select sum(coins) from profiles where is_bot) = (select count(*) * 500 from profiles where is_bot), 'Kalle sammelt nichts');
  perform t_assert((select count(*) from games where winner = me) = 2 and (leaderboard() @> jsonb_build_array(jsonb_build_object('id', me, 'wins', 0))), 'Rangliste: Siege nur gegen Menschen');
  perform t_assert((player_stats()->>'duels')::int = 0 and (player_stats()->>'games')::int = 1, 'Statistik wie Solo');
  g2 := rematch(g); perform t_assert((select count(*) from game_players where game_id = g2) = 2 and (select mode from games where id = g2) = 'solo', 'Revanche gegen Kalle');
  perform forfeit_game(g2); perform t_assert((select status from games where id = g2) = 'aborted' and not exists (select 1 from game_players where game_id = g2 and reward is not null), 'Abbrechen bringt nichts');
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c0a1', false);
  perform t_expect_error(format('select kniffel_bot_step(%L)', g), 'Nicht dein Spiel');
end $$;
set role authenticated;
select t_expect_error($$select kniffel_bot_pick('{}', '{1,1,1,1,1}', '{}')$$, 'permission denied');
reset role;
