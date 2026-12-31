-- Push-Warteschlange, Online-Anzeige, Freunde (ohne pg_net: geprüft wird push_queue)
\set QUIET on
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
delete from t_ctx; delete from push_queue; delete from user_seen;
create or replace function public.t_q(u uuid) returns text language sql security definer as $$
  select string_agg(title || ' | ' || body || case when sent_at is null then ' (wartet)' else '' end, ' ;; ' order by tag) from public.push_queue where user_id = u $$;
create or replace function public.t_clear() returns void language sql security definer as $$ delete from public.push_queue $$;
grant execute on function public.t_q(uuid), public.t_clear() to authenticated;

set role authenticated;
select t_as(:A);
select t_expect_error($$select * from push_subs$$, 'permission denied');
select t_expect_error($$select * from push_queue$$, 'permission denied');
select t_expect_error($$select * from user_seen$$, 'permission denied');
select t_expect_error($$select push_notify(auth.uid(), 'x', 'x', 'x', '/')$$, 'permission denied');
select t_expect_error($$select is_online(auth.uid())$$, 'permission denied');
select t_expect_error($$select push_test()$$, 'keinem Gerät');
select t_expect_error(format('select push_subscribe(%L, %L, %L)', 'https://boese.example/x', repeat('A', 87), repeat('A', 22)), 'Unbekannter Push-Dienst');
select t_expect_error(format('select push_subscribe(%L, %L, %L)', 'https://fcm.googleapis.com.boese.example/x', repeat('A', 87), repeat('A', 22)), 'Unbekannter Push-Dienst');
select t_expect_error(format('select push_subscribe(%L, %L, %L)', 'https://fcm.googleapis.com/x', 'kurz', repeat('A', 22)), 'Schlüssel');
select t_as(:B);
select push_subscribe('https://web.push.apple.com/b1', repeat('A', 87), repeat('A', 22));

-- ── Live-Kniffel: Herausforderung, dann Zug ──
select t_as(:A);
insert into t_ctx values ('g', create_group_game('duel', '{}', array[:B]::uuid[]));
select t_assert(t_q(:B) like '⚔️ Alice fordert dich heraus | Kniffel%', 'Herausforderung: ' || coalesce(t_q(:B), '-'));
select t_assert(t_q(:B) not like '%;;%', 'nur eine Nachricht');
select t_assert(t_q(:A) is null, 'ohne Gerät nichts');
do $$ declare g uuid := (select v::uuid from t_ctx where k = 'g'); begin
  if (select current_player from games where id = g) = '00000000-0000-0000-0000-00000000000b' then
    perform t_as('00000000-0000-0000-0000-00000000000b'); perform roll_dice(g); perform score_category(g, 'chance'); end if; end $$;
select t_clear();
select t_as(:A);
select roll_dice((select v::uuid from t_ctx where k = 'g'));
select t_assert(t_q(:B) is null, 'Würfeln allein meldet nichts');
select score_category((select v::uuid from t_ctx where k = 'g'), 'ones');
select t_assert(t_q(:B) = '🎲 Du bist dran! | Kniffel gegen Alice', 'Du bist dran: ' || coalesce(t_q(:B), '-'));
select t_as(:B); select roll_dice((select v::uuid from t_ctx where k = 'g')); select score_category((select v::uuid from t_ctx where k = 'g'), 'ones');

-- ── App offen: wartet; danach noch da = verworfen, danach weg = nachgeschickt ──
select t_clear(); select seen_ping(true);
select t_as(:A); select roll_dice((select v::uuid from t_ctx where k = 'g')); select score_category((select v::uuid from t_ctx where k = 'g'), 'twos');
select t_assert(t_q(:B) like '🎲 Du bist dran!%(wartet)', 'online: erstmal warten');
reset role;
select push_tick(); select t_assert(t_q(:B) like '%(wartet)', 'noch zu früh');
update push_queue set created_at = now() - interval '50 seconds'; update user_seen set seen_at = now() - interval '65 seconds';
select push_tick(); select t_assert(t_q(:B) = '🎲 Du bist dran! | Kniffel gegen Alice', 'nachgeschickt');
update push_queue set sent_at = null; update user_seen set seen_at = now();
select push_tick(); select t_assert(t_q(:B) is null, 'hat es in der App gesehen');
-- selbst gezogen: Wartendes ist überholt
insert into push_queue(user_id, tag, title, body, url, created_at) select :B, 'game-' || v, 'alt', 'alt', '/', now() - interval '20 seconds' from t_ctx where k = 'g';
set role authenticated; select t_as(:B); select roll_dice((select v::uuid from t_ctx where k = 'g')); select score_category((select v::uuid from t_ctx where k = 'g'), 'twos');
select t_assert(t_q(:B) is null, 'Überholtes fliegt raus');
-- ── Weggelegt, Aufgeben = Spiel vorbei ──
select seen_ping(false);
select t_as(:A); select forfeit_game((select v::uuid from t_ctx where k = 'g'));
select t_assert(t_q(:B) = '🏁 Spiel vorbei | Kniffel · Du hast gewonnen! 🏆', 'Ende: ' || coalesce(t_q(:B), '-'));

-- ── Unabhängig (6er): fertig = der andere ist gefragt ──
select t_clear();
insert into t_ctx values ('as', create_group_game('async', '{"variant":"six"}', array[:B]::uuid[]));
select t_assert(t_q(:B) = '⚔️ Alice fordert dich heraus | 6er-Kniffel · Du bist dran', 'async Herausforderung: ' || coalesce(t_q(:B), '-'));
select t_clear();
do $$ declare c text; g uuid := (select v::uuid from t_ctx where k = 'as'); begin
  foreach c in array (kniffel_cats('{"variant":"six"}'))[1:22] loop perform async_roll(g); perform async_score(g, c); end loop; end $$;
select t_assert(t_q(:B) is null, 'einzelne Züge melden nichts');
select async_roll((select v::uuid from t_ctx where k = 'as')); select async_score((select v::uuid from t_ctx where k = 'as'), 'kniffel');
select t_assert(t_q(:B) = '⏳ Alice ist fertig | 6er-Kniffel · Jetzt bist du gefragt', 'async fertig: ' || coalesce(t_q(:B), '-'));

-- ── Runde per Code ──
select t_clear(); select t_as(:B);
insert into t_ctx values ('c', create_group_game('duel', '{}', null, 2));
reset role; insert into t_ctx select 'code', code from games where id = (select v::uuid from t_ctx where k = 'c'); set role authenticated;
select t_as(:A); select join_any((select v from t_ctx where k = 'code'));
select t_assert(t_q(:B) like '🎲 Los geht’s! | Kniffel mit Alice%', 'Start: ' || coalesce(t_q(:B), '-'));

-- ── Saal ──
select t_clear();
insert into t_ctx values ('m', match_create('schocken', 'async', '{}', array[:B]::uuid[]));
select t_assert(t_q(:B) like '⚔️ Alice fordert dich heraus | Schocken%', 'Saal: ' || coalesce(t_q(:B), '-'));
select t_clear(); insert into t_ctx values ('bot', match_create('schocken', 'bot', '{}', null, 2));
select t_assert(t_q(:B) is null, 'Bot-Spiele still');
select match_leave((select v::uuid from t_ctx where k = 'm'));
select t_assert(t_q(:B) like '🏁 Spiel vorbei | Schocken%', 'Saal Ende: ' || coalesce(t_q(:B), '-'));

-- ── Zettel ──
select t_clear();
select paper_submit(gen_random_uuid(), '{}', jsonb_build_array(t_p(:A, '', t_sheet('{}')), t_p(:B, '', t_sheet('{}'))));
select t_assert(t_q(:B) = '📝 Stimmt der Zettel? | Alice hat euren Zettel geschickt', 'Zettel: ' || coalesce(t_q(:B), '-'));

-- ── Freunde ──
select t_clear();
select t_expect_error('select friend_add(auth.uid())', 'selbst');
select t_expect_error($$select friend_add((select id from profiles where is_bot limit 1))$$, 'nicht gefunden');
select t_expect_error($$insert into friendships(a, b, asked_by) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', auth.uid())$$, 'permission denied');
select t_assert(friend_add(:B) = 'asked' and friend_add(:B) = 'asked', 'Anfrage');
select t_assert(t_q(:B) like '👥 Alice will dein Kumpel sein%', 'Anfrage-Push');
select t_assert(friends_list()->0->>'status' = 'out' and friends_list()->0->'seen' = 'null', 'offen, kein Online-Status');
select t_as(:C); select t_assert(friends_list() = '[]' and (select count(*) from friendships) = 0, 'Fremde sehen nichts');
select friend_remove(:A);
select t_as(:B); select t_assert(friends_list()->0->>'status' = 'in', 'eingehend');
select seen_ping(true);
select t_as(:A); select t_assert((friends_list()->0->>'online')::boolean is false, 'online erst nach Annahme sichtbar');
select t_as(:B); select t_assert(friend_add(:A) = 'friends', 'angenommen');
select t_as(:A); select t_assert(friends_list()->0->>'status' = 'friend' and (friends_list()->0->>'online')::boolean, 'Freund online');
select t_as(:B); select seen_ping(false);
select t_as(:A); select t_assert((friends_list()->0->>'online')::boolean is false, 'weggelegt = offline');
select friend_remove(:B); select t_assert(friends_list() = '[]', 'entfernt');

-- Probe + abmelden
select t_as(:B); select push_test(); select t_expect_error('select push_test()', 'Kurz warten');
select t_as(:A); select push_unsubscribe('https://web.push.apple.com/b1');
reset role; select t_assert((select count(*) from push_subs) = 1, 'fremdes Gerät nicht abmeldbar');
set role authenticated; select t_as(:B); select push_unsubscribe('https://web.push.apple.com/b1');
reset role; select t_assert((select count(*) from push_subs) = 0, 'abgemeldet');
delete from matches where id = (select v::uuid from t_ctx where k = 'bot');
