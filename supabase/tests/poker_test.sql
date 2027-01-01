-- Tests: Poker (Ablauf, Side-Pots, Button, Mindesterhöhung, Nachkaufen, Aufstehen, Coins, Geheimhaltung, Bots)
\set QUIET on
insert into auth.users(id, email, raw_user_meta_data)
  select ('00000000-0000-0000-0000-00000000c0d' || i)::uuid, 'pokertest' || i || '@k.test', jsonb_build_object('username', 'poker_f' || i) from generate_series(1, 4) i;
update profiles set coins = 10000 where username like 'poker_f%';
create table if not exists public.t_p (k text primary key, v uuid);
grant select on t_p to authenticated;

create or replace function t_u(i int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-00000000c0d' || i)::uuid $$;
create or replace function t_me(u uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false) $$;
-- „Ah Kd 10c“ → Karten
create or replace function t_k(p text) returns int[] language sql as $$
  select array_agg((position(right(x, 1) in 'shdc') - 1) * 13 + array_position('{A,2,3,4,5,6,7,8,9,10,J,Q,K}'::text[], left(x, -1)) - 1 order by o) from unnest(string_to_array(p, ' ')) with ordinality t(x, o) $$;
-- Plätze festlegen (1..n im Uhrzeigersinn), Stapel setzen, Button rückt von Platz b eins weiter (zu zweit: Platz b wird Big Blind), neu geben; danach Karten unterschieben
create or replace function t_table(g uuid, p_stacks int[], b int, p_board text default null, p_hands text[] default null) returns void language plpgsql as $$
declare s jsonb; i int; n int := array_length(p_stacks, 1);
begin
  select state into s from matches where id = g;
  s := jsonb_set(s, '{order}', (select jsonb_agg(t_u(x)) from generate_series(1, n) x)) || jsonb_build_object('phase', 'show', 'dead', 0,
    'sbi', b % n, 'bbi', case when n = 2 then b % n else (b + 1) % n end);
  for i in 1..n loop s := pk_set(s, t_u(i)::text, jsonb_build_object('stack', p_stacks[i], 'in', 0, 'bet', 0)); end loop;
  update matches set state = s where id = g;
  perform poker_deal(g);
  if p_board is not null then update match_hidden set data = jsonb_build_object('board', to_jsonb(t_k(p_board))) where match_id = g; end if;
  if p_hands is not null then for i in 1..n loop update match_private set data = jsonb_build_object('hand', to_jsonb(t_k(p_hands[i]))) where match_id = g and user_id = t_u(i); end loop; end if;
end $$;
create or replace function t_act(g uuid, i int, p_type text, p_amount int default null) returns void language plpgsql as $$
begin perform t_me(t_u(i)); perform poker_act(g, p_type, p_amount); end $$;
create or replace function t_s(g uuid) returns jsonb language sql as $$ select state from matches where id = g $$;
create or replace function t_st(g uuid, i int) returns int language sql as $$ select pk_n(state, t_u(i)::text, 'stack') from matches where id = g $$;
create or replace function t_turn(g uuid) returns int language sql as $$ select right(turn::text, 1)::int from matches where id = g $$;
-- Alle Chips am Tisch
create or replace function t_chips(g uuid) returns int language sql as $$
  select (select sum(pk_n(state, x, 'stack')) from jsonb_array_elements_text(state->'order') x)::int
    + case when state->>'phase' = 'bet' then (select sum(pk_n(state, x, 'in')) from jsonb_array_elements_text(state->'order') x)::int + (state->>'dead')::int else 0 end from matches where id = g $$;
create or replace function t_new(k text, p_set jsonb, p_n int, p_stake int default 0) returns uuid language plpgsql as $$
declare g uuid;
begin
  perform t_me(t_u(1));
  g := match_create('poker', 'live', p_set, (select array_agg(t_u(x)) from generate_series(2, p_n) x), null, p_stake);
  insert into t_p values (k, g); return g;
end $$;

do $$ begin perform t_assert(poker_top(0, 13) = 0.005 and poker_top(6, 14) > 0.95 and poker_top(0, 12) < 0.03, 'Startkarten'); end $$;
-- ───────── Heads-up: Dealer = Small Blind, vor dem Flop zuerst dran, danach zuletzt ─────────
do $$ declare g uuid := t_new('hu', '{"start":1000,"levels":[10,20,40],"every":2,"secs":30}', 2); s jsonb;
begin
  perform t_table(g, '{1000,1000}', 1, 'Ah Kd 7c 2s 3h', '{As Ad,Kh Qh}');
  s := t_s(g);
  perform t_assert((s->>'btn')::int = 1 and (s->>'sbi')::int = 1 and (s->>'bbi')::int = 0, 'Big Blind einen weiter, Button = Small Blind ' || s::text);
  perform t_assert(t_turn(g) = 2 and t_st(g, 2) = 990 and t_st(g, 1) = 980, 'Dealer beginnt vor dem Flop');
  begin perform t_act(g, 1, 'check'); raise exception 'x'; exception when others then perform t_assert(sqlerrm = 'Du bist nicht dran', sqlerrm); end;
  begin perform t_act(g, 2, 'check'); raise exception 'x'; exception when others then perform t_assert(sqlerrm like 'Checken geht nicht%', sqlerrm); end;
  begin perform t_act(g, 2, 'raise', 39); raise exception 'x'; exception when others then perform t_assert(sqlerrm = 'Mindestens auf 40', sqlerrm); end;
  begin perform t_act(g, 2, 'raise', 1001); raise exception 'x'; exception when others then perform t_assert(sqlerrm like 'So viele Chips%', sqlerrm); end;
  perform t_act(g, 2, 'call');
  perform t_assert(t_turn(g) = 1 and (t_s(g)->>'street')::int = 0, 'Big Blind hat noch die Option');
  perform t_act(g, 1, 'check');
  s := t_s(g);
  perform t_assert(jsonb_array_length(s->'board') = 3 and t_turn(g) = 1, 'Flop, Big Blind zuerst');
  -- Doppeltipper: alte Schrittnummer bewirkt nichts
  perform t_me(t_u(1)); perform poker_act(g, 'check', null, (s->>'nr')::int - 1);
  perform t_assert(t_turn(g) = 1, 'alte Schrittnummer wird ignoriert');
  perform t_act(g, 1, 'raise', 100); perform t_act(g, 2, 'raise', 200);
  begin perform t_act(g, 1, 'raise', 250); raise exception 'x'; exception when others then perform t_assert(sqlerrm = 'Mindestens auf 300', sqlerrm); end;
  perform t_act(g, 1, 'raise', 500); perform t_act(g, 2, 'fold');
  s := t_s(g);
  perform t_assert(s->>'phase' = 'show' and t_st(g, 1) = 1220 and t_st(g, 2) = 780, 'ohne Showdown gewonnen: ' || t_st(g, 1));
  perform t_assert((s->'result'->'refund'->>'amt')::int = 300 and (s->'result'->'won'->>t_u(1)::text)::int = 440, 'Überzähliges zurück ' || (s->'result')::text);
  perform t_assert(not s->'p'->(t_u(1)::text) ? 'cards' and not (s->'result'->>'showdown')::boolean, 'Gewinner muss nicht zeigen');
  perform t_me(t_u(1)); perform poker_show(g);
  perform t_assert(t_s(g)->'p'->(t_u(1)::text)->'cards' = '[0,26]', 'freiwillig gezeigt');
  -- Weiter: erst wenn beide getippt haben
  perform poker_next(g); perform t_assert(t_s(g)->>'phase' = 'show', 'einer reicht nicht');
  perform t_me(t_u(2)); perform poker_next(g);
  s := t_s(g);
  perform t_assert(s->>'phase' = 'bet' and (s->>'btn')::int = 0 and (s->>'bbi')::int = 1, 'Button wechselt');
  perform t_assert(not s->'p'->(t_u(1)::text) ? 'cards', 'gezeigte Karten sind wieder weg');
  perform t_assert((s->>'bb')::int = 40, 'nach 2 Händen steigen die Blinds ' || (s->>'bb'));
  perform t_assert(t_chips(g) = 2000, 'Chips bleiben erhalten');
end $$;

-- ───────── Side-Pots, geteilter Pott, überzähliger Chip ─────────
do $$ declare g uuid := t_new('side', '{"start":1000,"levels":[10],"every":0,"secs":0,"rebuys":3}', 4); s jsonb;
begin
  -- Button Platz 1, SB 2, BB 3; Platz 4 beginnt
  perform t_table(g, '{100,300,1000,1000}', 4, 'Ah 9d 7c 2s 3h', '{As Ad,Ks Kd,Qs Qd,Js Jd}');
  s := t_s(g);
  perform t_assert(t_turn(g) = 4 and (s->>'btn')::int = 0, 'Button auf Platz 1, links vom Big Blind beginnt: ' || t_turn(g));
  perform t_act(g, 4, 'raise', 600); perform t_act(g, 1, 'allin'); perform t_act(g, 2, 'allin'); perform t_act(g, 3, 'call');
  perform t_assert(t_turn(g) = 3 and (t_s(g)->>'street')::int = 1, 'zwei können noch setzen');
  perform t_act(g, 3, 'check'); perform t_act(g, 4, 'raise', 200); perform t_act(g, 3, 'fold');
  s := t_s(g);
  -- Haupttopf 400 (Asse), Nebentopf 3×200 = 600 (Könige), Nebentopf 2×300 = 600 (Buben, einziger Übriger)
  perform t_assert(s->'result'->'pots'->0->>'amt' = '400' and s->'result'->'pots'->1->>'amt' = '600' and s->'result'->'pots'->2->>'amt' = '600', 'Töpfe ' || (s->'result'->'pots')::text);
  perform t_assert(t_st(g, 1) = 400 and t_st(g, 2) = 600 and t_st(g, 3) = 400 and t_st(g, 4) = 1000, 'Side-Pots richtig verteilt');
  perform t_assert((s->'result'->>'run')::int = 1 and jsonb_array_length(s->'board') = 5, 'Board läuft durch');
  perform t_assert(s->'p'->(t_u(2)::text) ? 'cards' and not s->'p'->(t_u(3)::text) ? 'cards', 'All-in wird gezeigt, Gepasstes nicht');

  -- Geteilt mit überzähligem Chip: Straße auf dem Board, 3 im Topf. Erster links vom Button bekommt ihn
  perform t_table(g, '{501,501,501,1000}', 4, '10h Jd Qc Ks Ah', '{2s 3d,2c 4d,5s 5d,6s 7d}');
  perform t_act(g, 4, 'fold'); perform t_act(g, 1, 'raise', 101); perform t_act(g, 2, 'fold'); perform t_act(g, 3, 'call');
  perform t_act(g, 3, 'check'); perform t_act(g, 1, 'check'); perform t_act(g, 3, 'check'); perform t_act(g, 1, 'check'); perform t_act(g, 3, 'check'); perform t_act(g, 1, 'check');
  perform t_assert(t_st(g, 1) = 506 and t_st(g, 3) = 506 and t_st(g, 2) = 491, 'Pott geteilt ' || t_st(g, 1) || '/' || t_st(g, 3));
  perform t_table(g, '{501,501,501,1000}', 4, '10h Jd Qc Ks Ah', '{2s 3d,2c 4d,5s 5d,6s 7d}');
  perform t_act(g, 4, 'raise', 41); perform t_act(g, 1, 'call'); perform t_act(g, 2, 'call'); perform t_act(g, 3, 'fold');
  perform t_act(g, 2, 'allin'); perform t_act(g, 4, 'fold'); perform t_act(g, 1, 'allin');
  -- 20 + 3 × 41 = 143 und 2 × 460 = 920: der ungerade Chip geht an Platz 2 (links vom Button)
  perform t_assert(t_st(g, 2) = 532 and t_st(g, 1) = 531, 'ungerader Chip links vom Button ' || t_st(g, 2));
end $$;

-- ───────── Kurzes All-in öffnet das Erhöhen nicht neu; volle Erhöhung schon ─────────
do $$ declare g uuid := t_new('short', '{"start":1000,"levels":[10],"every":0,"secs":0}', 3); s jsonb;
begin
  perform t_table(g, '{1000,150,1000}', 3); -- Button 1, SB 2, BB 3
  perform t_act(g, 1, 'raise', 100); perform t_act(g, 2, 'allin'); -- 150: nur 50 mehr statt 80
  begin perform t_act(g, 3, 'raise', 220); raise exception 'x'; exception when others then perform t_assert(sqlerrm = 'Mindestens auf 230', sqlerrm); end;
  perform t_act(g, 3, 'call');
  begin perform t_act(g, 1, 'raise', 400); raise exception 'x'; exception when others then perform t_assert(sqlerrm like 'Erhöhen geht hier nicht%', sqlerrm); end;
  perform t_act(g, 1, 'allin'); -- wird zum Call
  perform t_assert(t_st(g, 1) = 850 and (t_s(g)->>'street')::int = 1, 'All-in ohne Recht zu erhöhen = Call');
  -- Kurzer Big Blind: trotzdem 20 zum Mitgehen
  perform t_table(g, '{1000,1000,5}', 3);
  s := t_s(g); perform t_assert((s->>'cur')::int = 20 and pk_b(s, t_u(3)::text, 'allin'), 'Big Blind kurz all-in');
  perform t_act(g, 1, 'fold');
  perform t_assert((t_s(g)->>'phase') = 'show', 'Small Blind hat mehr als der kurze Big Blind: keine Aktion mehr nötig');
  perform t_assert(t_chips(g) = 2005, 'Chips stimmen');
end $$;

-- ───────── Dead Button: Small Blind fliegt raus, Button bleibt beim leeren Platz ─────────
do $$ declare g uuid := t_new('dead', '{"start":1000,"levels":[10],"every":0,"secs":0}', 4); s jsonb;
begin
  perform t_table(g, '{1000,1000,0,1000}', 4); -- vorher SB Platz 1, BB Platz 2 → BB 4 (3 ist pleite), SB 2, Button 1
  s := t_s(g);
  perform t_assert((s->>'btn')::int = 0 and (s->>'sbi')::int = 1 and (s->>'bbi')::int = 3 and pk_b(s, t_u(3)::text, 'out') and pk_n(s, t_u(3)::text, 'place') = 4, 'Pleite = Platz 4, Blinds rücken ' || s::text);
  -- Big Blind (4) verliert alles: nächste Hand ohne Small Blind, Button auf Platz 2
  update matches set state = pk_set(state || '{"phase":"show"}', t_u(4)::text, '{"stack":0}') where id = g;
  update matches set state = pk_set(pk_set(state, t_u(1)::text, '{"stack":1500}'), t_u(2)::text, '{"stack":1500}') where id = g;
  perform poker_deal(g);
  s := t_s(g);
  perform t_assert((s->>'bbi')::int = 0 and (s->>'sbi')::int = 1 and (s->>'btn')::int = 1 and pk_n(s, t_u(4)::text, 'place') = 3, 'zu zweit: Dealer = Small Blind');
end $$;

-- ───────── Turnier um Coins: Nachkaufen, Preise, Aufgeben ─────────
do $$ declare g uuid; s jsonb; c int; i int;
begin
  g := t_new('tour', '{"start":1000,"levels":[10],"every":0,"rebuys":1,"payout":2,"secs":30}', 3, 100);
  perform t_assert((select sum(coins) from profiles where username like 'poker_f%') = 39700 and (select pot from matches where id = g) = 300, 'Buy-in bezahlt');
  perform t_table(g, '{1000,1000,1000}', 3, 'Ah 9d 7c 2s 3h', '{As Ad,Ks Kd,Qs Qd}');
  perform t_act(g, 1, 'allin'); perform t_act(g, 2, 'allin'); perform t_act(g, 3, 'fold');
  perform t_assert(t_st(g, 2) = 0 and t_st(g, 1) = 2020, 'Platz 2 pleite');
  perform t_me(t_u(3)); begin perform poker_rebuy(g); raise exception 'x'; exception when others then perform t_assert(sqlerrm like 'Nachkaufen geht gerade nicht%', sqlerrm); end;
  perform t_me(t_u(2)); perform poker_rebuy(g);
  perform t_assert(t_st(g, 2) = 1000 and (select pot from matches where id = g) = 400 and (select coins from profiles where id = t_u(2)) = 9800, 'nachgekauft');
  begin perform poker_rebuy(g); raise exception 'x'; exception when others then perform t_assert(sqlerrm like 'Nachkaufen geht%', sqlerrm); end;
  update matches set state = state || '{"hand":7}' where id = g;
  -- 3 gibt auf: Platz 3, dann verliert 2 → Platz 2
  perform t_me(t_u(3)); perform match_leave(g);
  perform t_table(g, '{2020,1000,0}', 3, 'Ah 9d 7c 2s 3h', '{As Ad,Ks Kd,2h 2c}');
  s := t_s(g); i := t_turn(g);
  perform t_act(g, i, 'allin'); perform t_act(g, 3 - i, 'call');
  perform t_assert(t_s(g)->>'phase' = 'show' and t_st(g, 2) = 0, 'zweites Mal pleite, kein Nachkauf mehr');
  update matches set deadline = now() - interval '1 second' where id = g; perform match_tick(g);
  perform t_assert((select status = 'finished' and winners = array[t_u(1)] and pot = 0 from matches where id = g), 'Turnier zu Ende');
  s := t_s(g);
  perform t_assert(pk_n(s, t_u(1)::text, 'prize') = 280 and pk_n(s, t_u(2)::text, 'prize') = 120 and pk_n(s, t_u(2)::text, 'place') = 2 and pk_n(s, t_u(3)::text, 'place') = 3, 'Preise 70/30 ' || (s->'p')::text);
  perform t_assert((select reward->>'net' from match_players where match_id = g and user_id = t_u(2)) = '-80', 'Netto mit Nachkauf');
  perform t_assert((select (reward->>'coins')::int from match_players where match_id = g and user_id = t_u(1)) = 55, 'Siegprämie');
  select sum(coins) into c from profiles where username like 'poker_f%';
  perform t_assert(c = 40000 + (select sum(coalesce((reward->>'coins')::int, 0) + coalesce((reward->>'levelBonus')::int, 0)) from match_players where match_id = g), 'Coins bleiben erhalten ' || c);
end $$;

-- ───────── Cash Game: Chips = Coins, aufstehen, auffüllen, zurück an den Tisch ─────────
do $$ declare g uuid; s jsonb; c int;
begin
  update profiles set coins = 10000 where username like 'poker_f%';
  g := t_new('cash', '{"format":"cash","start":5,"levels":[5],"every":0,"secs":0}', 3, 500);
  perform t_assert((t_s(g)->'p'->(t_u(1)::text)->>'stack')::int + pk_n(t_s(g), t_u(1)::text, 'in') = 500, 'Einkauf = Chips');
  perform t_table(g, '{500,500,500}', 3, 'Ah 9d 7c 2s 3h', '{As Ad,Ks Kd,Qs Qd}');
  perform t_act(g, 1, 'allin'); perform t_act(g, 2, 'allin'); perform t_act(g, 3, 'fold');
  perform t_me(t_u(3)); perform poker_rebuy(g);
  perform t_assert(t_st(g, 3) = 500 and (select coins from profiles where id = t_u(3)) = 9490, 'auf 500 aufgefüllt');
  -- 2 ist pleite und kauft nicht nach: setzt aus, Spiel geht weiter, später zurück
  update matches set deadline = now() - interval '1 second' where id = g; perform match_tick(g);
  s := t_s(g);
  perform t_assert(s->>'phase' = 'bet' and not pk_b(s, t_u(2)::text, 'dealt') and not pk_b(s, t_u(2)::text, 'out'), 'Pleite setzt aus');
  perform t_me(t_u(2)); perform poker_rebuy(g);
  perform t_assert(t_st(g, 2) = 500 and not pk_b(t_s(g), t_u(2)::text, 'dealt'), 'nachgekauft, ab nächster Hand dabei');
  -- 1 steht mitten in der Hand auf: Einsatz bleibt liegen, Rest wird ausgezahlt
  c := t_st(g, 1);
  perform t_me(t_u(1)); perform match_leave(g);
  perform t_assert((select coins from profiles where id = t_u(1)) = 9500 + c, 'mit Chips aufgestanden');
  perform t_assert((select not forfeited from match_players where match_id = g and user_id = t_u(1)), 'Aufstehen ist kein Aufgeben');
  perform t_assert((select pot from matches where id = g) = t_chips(g), 'Coins am Tisch = Chips am Tisch');
  perform t_me(t_u(3)); perform match_leave(g);
  perform t_assert((select status = 'finished' and pot = 0 from matches where id = g), 'Letzter am Tisch: Schluss');
  perform t_assert((select sum(coins) from profiles where username like 'poker_f%') = 40000
    + (select sum(coalesce((reward->>'coins')::int, 0) + coalesce((reward->>'levelBonus')::int, 0)) from match_players where match_id = g), 'Cash Game: Coins bleiben erhalten');
  perform t_assert((select winners from matches where id = g) = array[t_u(1)], 'größter Gewinn siegt');
end $$;

-- ───────── Abbruch durch Admin, Zeitablauf, Pot-Limit, Ante, Muck ─────────
do $$ declare g uuid; s jsonb; i int;
begin
  update profiles set coins = 10000 where username like 'poker_f%';
  g := t_new('abort', '{"format":"cash","levels":[5],"every":0}', 3, 500);
  perform match_abort(g);
  perform t_assert((select sum(coins) from profiles where username like 'poker_f%') = 40000, 'Abbruch: alles zurück');
  g := t_new('abort2', '{"start":1000,"levels":[5]}', 3, 500); perform match_abort(g);
  perform t_assert((select bool_and(coins = 10000) from profiles where username like 'poker_f%'), 'Abbruch Turnier: Buy-in zurück');

  g := t_new('time', '{"start":1000,"levels":[10],"every":0,"secs":20,"ante":true,"limit":"pl","open":false}', 3);
  perform t_table(g, '{1000,1000,1000}', 3, 'Ah 9d 7c 2s 3h', '{Qs Qd,Ks Kd,As Ad}'); -- Button 1, SB 2, BB 3
  s := t_s(g);
  perform t_assert((s->>'dead')::int = 20 and t_st(g, 3) = 960 and t_chips(g) = 3000, 'Big-Blind-Ante');
  begin perform t_act(g, 1, 'raise', 91); raise exception 'x'; exception when others then perform t_assert(sqlerrm = 'Pot-Limit: höchstens 90', sqlerrm); end;
  update matches set deadline = now() - interval '1 second' where id = g; perform match_tick(g);
  perform t_assert(pk_b(t_s(g), t_u(1)::text, 'folded') and t_turn(g) = 2 and pk_n(t_s(g), t_u(1)::text, 'miss') = 1, 'Zeit um: Fold');
  perform t_me(t_u(2)); perform poker_time(g);
  perform t_assert((select deadline > now() + interval '45 seconds' from matches where id = g) and pk_n(t_s(g), t_u(2)::text, 'time') = 1, 'Zeitbank');
  perform t_act(g, 2, 'call'); perform t_act(g, 3, 'check');
  for i in 1..3 loop perform t_act(g, 2, 'check'); perform t_act(g, 3, 'check'); end loop;
  s := t_s(g);
  perform t_assert(s->'p'->(t_u(2)::text) ? 'cards' and s->'p'->(t_u(3)::text) ? 'cards', 'Platz 2 muss zuerst zeigen, 3 gewinnt');
  perform t_table(g, '{1000,1000,1000}', 3, 'Ah 9d 7c 2s 3h', '{Qs Qd,As Ad,Ks Kd}');
  perform t_act(g, 1, 'fold'); perform t_act(g, 2, 'call'); perform t_act(g, 3, 'check');
  for i in 1..3 loop perform t_act(g, 2, 'check'); perform t_act(g, 3, 'check'); end loop;
  s := t_s(g);
  perform t_assert(not s->'p'->(t_u(3)::text) ? 'cards' and not s->'result'->'score' ? t_u(3)::text, 'Verlierer wirft verdeckt weg');
end $$;

-- ───────── Geheimhaltung ─────────
set role authenticated;
select t_me(t_u(1));
select t_assert((select count(*) from match_private where match_id = (select v from t_p where k = 'time')) <= 1, 'nur die eigenen Karten');
reset role;
do $$ declare g uuid; s text;
begin
  g := t_new('secret', '{"start":1000,"levels":[10]}', 3);
  set local role authenticated;
  perform t_assert((select count(*) from match_private where match_id = g) = 1, 'nur eine Hand sichtbar');
  begin perform 1 from match_hidden; raise exception 'offen'; exception when insufficient_privilege then null; end;
  begin perform poker_deal(g); raise exception 'offen'; exception when insufficient_privilege then null; end;
  begin perform poker_do(g, t_u(2), 'fold'); raise exception 'offen'; exception when insufficient_privilege then null; end;
  select state::text into s from matches where id = g;
  perform t_assert(s not like '%"cards"%' and s not like '%"hand": [%', 'keine Karten im öffentlichen Stand');
end $$;
-- ───────── Einstellungen werden gesäubert, nie abgelehnt ─────────
select t_assert(poker_settings('{"levels":[50,20,"x",1e9],"start":-5,"every":"nix","secs":3,"payout":9,"bots":77}', 0, 'live') @> '{"levels":[1],"start":20,"every":0,"secs":10,"payout":3,"bots":5}', 'Unsinn wird ersetzt');
select t_assert(poker_settings('{"levels":[25,50,40,100],"unit":"min","every":5}', 0, 'async') @> '{"levels":[25,50,50,100],"unit":"hands","secs":0}', 'Nebenbei: nach Händen');

-- ───────── Um Coins gegen Bots: das Haus zahlt für sie ein, Gewinne der Bots gehen zurück ─────────
do $$ declare g uuid; g2 uuid; c0 int; b0 int; s jsonb; r jsonb;
begin
  update profiles set coins = 10000 where id = t_u(1); select sum(coins) into b0 from profiles where is_bot;
  perform t_me(t_u(1)); g := match_create('poker', 'bot', '{"start":1000,"levels":[10],"botLevel":1}', null, 4, 500);
  perform t_assert((select pot = 2000 and (settings->>'botLevel')::int = 3 from matches where id = g) and (select coins from profiles where id = t_u(1)) = 9500, 'Pott mit Haus-Einsatz, Bots stark');
  update matches set state = jsonb_set(state || '{"hand":6}', '{p}', (select jsonb_object_agg(k, v || jsonb_build_object('stack', case when k = t_u(1)::text then 4000 else 0 end, 'in', 0, 'bet', 0)) from jsonb_each(state->'p') e(k, v))) || '{"phase":"show","dead":0}' where id = g;
  perform poker_deal(g);
  perform t_assert((select status = 'finished' and winners = array[t_u(1)] and pot = 0 from matches where id = g) and (select coins from profiles where id = t_u(1)) = 11500, 'Sieg gegen Bots zahlt den ganzen Pott, sonst keine Coins: ' || (select coins from profiles where id = t_u(1)));
  g2 := match_rematch(g);
  perform t_assert((select pot from matches where id = g2) = 2000 and (select coins from profiles where id = t_u(1)) = 11000, 'Revanche mit Einsatz');
  perform match_leave(g2);
  perform t_assert((select status = 'finished' and pot = 0 from matches where id = g2) and (select coins from profiles where id = t_u(1)) = 11000, 'Aufgeben kostet den Einsatz');
  g := match_create('poker', 'bot', '{"format":"cash"}', null, 3, 1000);
  select pk_n(state, t_u(1)::text, 'stack') into c0 from matches where id = g;
  perform match_leave(g);
  perform t_assert((select coins from profiles where id = t_u(1)) = 10000 + c0 and (select status = 'finished' and pot = 0 from matches where id = g), 'Cash Game gegen Bots: Chips mitgenommen');
  perform t_assert((select (reward->>'xp')::int = 0 from match_players where match_id = g and user_id = t_u(1)), 'Hinsetzen und aufstehen bringt nichts');
  perform t_assert((select sum(coins) from profiles where is_bot) = b0, 'Bots sammeln keine Coins');
  r := poker_recap(g); perform t_assert(r ? 'hands' and r ? 'picks', 'Rückblick ' || r::text);
  perform t_me(t_u(2)); begin perform poker_recap(g); raise exception 'x'; exception when others then perform t_assert(sqlerrm = 'Nicht dein Spiel', sqlerrm); end;
  update profiles set coins = 10000 where username like 'poker_f%';
end $$;

-- ───────── Bots: gemischt mit Freunden, allein, mit Einsatz verboten; Simulation mit Chip-Erhaltung ─────────
do $$ declare g uuid; n int;
begin
  g := t_new('mix', '{"start":1000,"levels":[10],"bots":3,"secs":30}', 2);
  perform t_assert((select vs_bot from matches where id = g) and (select count(*) from match_players where match_id = g) = 5, 'zwei Leute, drei Bots');
  perform t_assert(not match_solo(g) and (select (settings->>'secs')::int from matches where id = g) = 30, 'mit Kumpel läuft die Uhr');
begin perform t_new('zuviel', '{}', 2, 2000); raise exception 'x'; exception when others then perform t_assert(sqlerrm like 'Beim Poker höchstens%', sqlerrm); end;
  perform t_me(t_u(2)); perform match_leave(g); perform t_me(t_u(1)); perform match_leave(g);
  perform t_assert((select status from matches where id = g) = 'finished', 'alle Menschen weg: vorbei');
end $$;
create table t_sim(variant text, n int, hands int, mins numeric, acts int, style text);
do $$ declare g uuid; v record; r int; s jsonb; total int; step int; t0 timestamptz; acts int; x text; folds int := 0; calls int := 0; raises int := 0; l jsonb;
begin
  perform t_me(t_u(1));
  for v in select * from (values ('HU Turbo', 1, '{"start":1000,"levels":[10,20,40,80,150,300,600],"every":4}'::jsonb, 3), ('4er Klassisch', 3, '{"start":1500,"levels":[10,15,25,40,60,90,125,200,300,500,800],"every":8}', 3),
      ('6er Klassisch', 5, '{"start":1500,"levels":[10,15,25,40,60,90,125,200,300,500,800],"every":8,"ante":true}', 4), ('6er Pot-Limit leicht', 5, '{"start":1000,"levels":[10,20,40,80,150,300,600],"every":4,"limit":"pl","botLevel":1}', 2),
      ('5er stark, Muck', 4, '{"start":1000,"levels":[10,20,40,80,150,300,600],"every":4,"open":false,"botLevel":3}', 2)) t(name, bots, cfg, runs) loop
    for r in 1..v.runs loop
      g := match_create('poker', 'bot', v.cfg, null, v.bots + 1, 0);
      total := (v.bots + 1) * (v.cfg->>'start')::int; acts := 0;
      for step in 1..20000 loop
        select state into s from matches where id = g and status = 'playing'; exit when s is null;
        perform t_assert(t_chips(g) = total, 'Chips stimmen nicht: ' || t_chips(g) || ' statt ' || total || ' ' || s::text);
        if s->>'phase' = 'show' then
          perform t_assert((select sum(z.value::int) from jsonb_each_text(s->'result'->'net') z) = 0, 'Hand ist ein Nullsummenspiel');
          perform t_me(t_u(1)); perform poker_next(g);
          if t_s(g)->>'phase' = 'show' and (select status from matches where id = g) = 'playing' then -- schon ausgeschieden o. ä.
            update matches set deadline = now() - interval '1 second' where id = g; perform match_tick(g);
          end if;
        else
          -- der Mensch spielt mit der Bot-Logik mit
          if t_turn(g) = 1 and (select turn from matches where id = g) = t_u(1) then
            update matches set state = pk_set(state, t_u(1)::text, '{"bot":true}') where id = g; perform poker_bot_move(g);
            update matches set state = pk_set(state, t_u(1)::text, '{"bot":false}') where id = g;
          else perform t_assert(poker_bot_move(g), 'Bot zieht'); end if;
          acts := acts + 1;
        end if;
      end loop;
      perform t_assert((select status from matches where id = g) = 'finished', 'Partie geht zu Ende');
      select state into s from matches where id = g;
      perform t_assert((select count(distinct pk_n(s, y, 'place')) from jsonb_array_elements_text(s->'order') y) = v.bots + 1, 'jeder hat seinen Platz ' || (s->'p')::text);
      insert into t_sim values (v.name, v.bots + 1, (s->>'hand')::int, null, acts, null);
    end loop;
  end loop;
end $$;
select 'Poker ' || variant || ': Ø ' || round(avg(hands)) || ' Hände, ' || round(avg(acts)) || ' Aktionen' from t_sim group by variant order by 1;
with l as (select p.display_name n, e->>1 t, (e->>3)::int st from match_moves mv, jsonb_array_elements(mv.data->'log') e, profiles p where mv.type = 'hand' and p.id::text = e->>0 and p.is_bot)
select 'Poker ' || n || ': vor dem Flop ' || round(100.0 * count(*) filter (where st = 0 and t = 'fold') / count(*) filter (where st = 0)) || ' % Fold, ' || round(100.0 * count(*) filter (where t in ('raise', 'bet')) / count(*)) || ' % Angriff' from l group by n order by 1;
-- Rückblick und Rangliste
do $$ declare g uuid; r jsonb; b jsonb;
begin
  perform t_me(t_u(1)); select id into g from matches where game = 'poker' and vs_bot and status = 'finished' order by (state->>'hand')::int desc limit 1;
  r := poker_recap(g);
  perform t_assert((r->>'hands')::int > 5 and r->'picks' ? 'worst' and r->'picks' ? 'loss' and jsonb_array_length(r->'picks'->'worst'->'hand') = 2, 'Rückblick ' || r::text);
  b := poker_board();
  perform t_assert(b->0 ? 'titles' and not exists (select 1 from jsonb_array_elements(b) e join profiles p on p.id::text = e->>'id' where p.is_bot), 'Rangliste ' || b::text);
end $$;
-- Kein Bot-Zug ist auf den Notausgang (Check/Fold nach Fehler) angewiesen: siehe Warnungen im Log
do $$ declare st jsonb;
begin
  perform t_me(t_u(1)); st := match_stats('poker');
  perform t_assert((st->>'played')::int > 10 and jsonb_array_length(st->'detail'->'kpis') = 6, 'Statistik ' || st::text);
  perform t_assert((st->>'pot')::int = 180 - 100 + 480 * 0 + (select (reward->>'net')::int from match_players where match_id = (select v from t_p where k = 'cash') and user_id = t_u(1)) + 100, 'Pott-Bilanz ' || (st->>'pot'));
end $$;
do $$ declare t0 timestamptz := clock_timestamp();
begin perform poker_equity(t_k('Ah Kd'), '{}', 5, 200); raise notice 'x'; perform set_config('t.ms', round(extract(milliseconds from clock_timestamp() - t0))::text, false); end $$;
select 'Poker Bot-Rechenzeit (5 Gegner, 200 Runden): ' || current_setting('t.ms') || ' ms';
-- ───────────── Partie abbrechen (0030) und Aufräumen nach einer Woche (0029), alle Saal-Spiele ─────────────
do $$
declare g uuid; x text; c bigint; n int;
begin
  perform set_config('role', 'postgres', true);
  delete from matches where created_by in (select id from profiles where username like 'poker_f%');
  update profiles set coins = 10000 where username like 'poker_f%';
  perform t_me(t_u(1));
  -- gegen Bots ohne Einsatz: spurlos weg
  g := match_create('poker', 'bot', '{}', null, 3, 0);
  perform t_me(t_u(2)); begin perform match_cancel(g); raise exception 'x'; exception when others then perform t_assert(sqlerrm = 'Spiel nicht gefunden', sqlerrm); end;
  perform t_me(t_u(1)); perform t_assert(match_cancel(g), 'gelöscht gemeldet'); perform t_assert(not exists (select 1 from matches where id = g), 'Bot-Partie gelöscht');
  -- gegen Bots mit Einsatz: Cash Game zahlt die Chips aus, Turnier-Einsatz ist weg
  g := match_create('poker', 'bot', '{"format":"cash","levels":[10]}', null, 3, 1000);
  perform t_assert(not match_cancel(g), 'nicht gelöscht'); perform t_assert((select status = 'finished' from matches where id = g), 'Cash Game beendet');
  perform t_assert((select coins between 9900 and 10100 from profiles where id = t_u(1)), 'Chips zurück');
  update profiles set coins = 10000 where id = t_u(1);
  g := match_create('poker', 'bot', '{"format":"tour"}', null, 3, 500);
  perform match_cancel(g); perform t_assert((select coins = 9500 from profiles where id = t_u(1)), 'Turnier: Einsatz weg');
  -- mit Kumpels im Warteraum: Einsätze zurück
  update profiles set coins = 10000 where username like 'poker_f%';
  g := match_create('poker', 'live', '{}', array[t_u(2)], null, 300);
  if (select status from matches where id = g) = 'waiting' then
    perform match_cancel(g);
    perform t_assert((select status = 'aborted' from matches where id = g) and (select sum(coins) = 40000 from profiles where username like 'poker_f%'), 'Warteraum: alles zurück');
  else delete from matches where id = g; end if;
  -- eine Woche nichts passiert: jedes Spiel fliegt raus, Einsätze zurück
  delete from matches where created_by = t_u(1); update profiles set coins = 10000 where username like 'poker_f%';
  n := 0;
  for x in select id from match_games where enabled loop
    perform t_me(t_u(1)); g := match_create(x, 'live', '{}', array[t_u(2)], 2, 100);
    if (select status from matches where id = g) = 'waiting' then perform match_start(g); end if;
    n := n + 1;
  end loop;
  perform t_assert((select count(*) from matches where created_by = t_u(1) and status = 'playing') = n and n >= 5, 'alle Spiele laufen');
  perform t_assert((select sum(coins) from profiles where username like 'poker_f%') = 40000 - 200 * n, 'Einsätze bezahlt');
  update matches set updated_at = now() - interval '8 days' where created_by = t_u(1);
  perform cleanup_stale();
  perform t_assert(not exists (select 1 from matches where created_by = t_u(1)), 'alle gelöscht');
  perform t_assert((select bool_and(coins = 10000) from profiles where username like 'poker_f%'), 'alle Einsätze zurück');
  raise notice 'Abbrechen ok, % Spiele', n;
end $$;

-- aufräumen, damit die folgenden Tests nur ihre eigenen Partien sehen
delete from matches where game = 'poker'; drop table t_sim, t_p; delete from auth.users where email like 'pokertest%';
