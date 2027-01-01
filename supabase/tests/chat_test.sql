-- Gruppenchat: wer darf rein, Rechte, Nachrichten, Spielkarte, Ergebnis, Push, Aufräumen
\set QUIET on
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set D '''00000000-0000-0000-0000-0000000000d1'''
reset role;
insert into auth.users(id, email, raw_user_meta_data) values (:D, 'chatd@x', '{"username":"Alicia"}') on conflict do nothing;
delete from t_ctx; delete from push_queue; delete from push_subs; delete from user_seen; delete from chats; delete from friendships; delete from realtime.messages;
-- A kennt B und D, B kennt C
insert into friendships(a, b, asked_by, accepted_at) values (:A, :B, :A, now()), (:A, :D, :A, now()), (:B, :C, :B, now());
insert into push_subs(endpoint, user_id, p256dh, auth) select 'https://web.push.apple.com/chat' || right(id::text, 2), id, repeat('A', 87), repeat('A', 22) from profiles where id in (:B, :C, :D);
create or replace function public.t_c() returns uuid language sql stable security definer as $$ select v::uuid from t_ctx where k = 'c' $$;
create or replace function public.t_msg(p text) returns bigint language sql stable security definer as $$ select max(id) from chat_messages where body = p $$;
create or replace function public.t_count(u uuid) returns int language sql security definer as $$ select count(*)::int from chat_messages where chat_id = t_c() $$;
create or replace function public.t_q(u uuid) returns text language sql security definer as $$ select string_agg(title || ' | ' || body, ' ;; ' order by tag) from public.push_queue where user_id = u $$;
create or replace function public.t_card() returns jsonb language sql stable security definer as $$ select data from chat_messages where kind = 'game' order by id desc limit 1 $$;
create or replace function public.t_clear() returns void language sql security definer as $$ delete from public.push_queue $$;
grant execute on function public.t_c(), public.t_msg(text), public.t_count(uuid), public.t_q(uuid), public.t_clear(), public.t_card() to authenticated;

set role authenticated; select t_as(:A);
select t_expect_error(format('select chat_start(array[%L]::uuid[])', :C), 'nur deine Kumpels');
select t_expect_error('select chat_start(array[]::uuid[])', 'mindestens einen');
select t_expect_error(format('select chat_start(array[%L]::uuid[], %L)', :B, repeat('x', 31)), '30 Zeichen');
insert into t_ctx values ('c', chat_start(array[:B]::uuid[], '  Kneipen   Runde '));
select t_assert(t_q(:B) = '💬 Alice hat dich in den Chat geholt | Kneipen Runde', 'Push beim Reinholen: ' || coalesce(t_q(:B), '-'));
select t_assert((chat_list()->0->>'name') = 'Kneipen Runde' and jsonb_array_length(chat_list()->0->'members') = 2, 'Chat in der Liste');

-- Nur wer drin ist, sieht etwas; niemand schreibt direkt in die Tabellen
select chat_send(t_c(), 'Hallo zusammen');
select t_expect_error(format('insert into chat_messages(chat_id, user_id, name, kind) values (%L, auth.uid(), %L, %L)', t_c(), 'x', 'text'), 'permission denied');
select t_expect_error(format('update chats set owner = %L', :A), 'permission denied');
select t_expect_error(format('select chat_post(%L, %L, %L)', t_c(), 'text', 'x'), 'permission denied');
select t_expect_error('select chat_cleanup()', 'permission denied');
select t_as(:C);
select t_assert((select count(*) from chats) + (select count(*) from chat_members) + (select count(*) from chat_messages) = 0 and chat_list() = '[]', 'Fremde sehen nichts');
select t_expect_error(format('select chat_send(%L, %L)', t_c(), 'Lasst mich rein'), 'gibt es nicht mehr');
select t_expect_error(format('select chat_react(%s, %L)', t_msg('Hallo zusammen'), '🔥'), 'gibt es nicht mehr');
select t_expect_error(format('select chat_add(%L, array[%L]::uuid[])', t_c(), :C), 'gibt es nicht mehr');

-- Zähler, gelesen, Live
select t_as(:B);
select t_assert((chat_list()->0->>'unread')::int = 1, 'eine ungelesene');
select chat_read(t_c(), 999999999);
select t_assert((chat_list()->0->>'unread')::int = 0, 'gelesen');
reset role;
select t_assert((select read_id = (select max(id) from chat_messages) from chat_members where user_id = :B), 'nicht weiter als die letzte Nachricht gelesen');
select t_assert((select count(*) from realtime.messages where topic = 'u-' || :C and payload->>'table' like 'chat%') = 0 and (select count(*) from realtime.messages where topic = 'u-' || :B and payload->>'table' = 'chat_messages') = 2, 'Live nur an Leute im Chat');
set role authenticated; select t_as(:B);

-- Nachholen: jeder nur eigene Kumpels, Neue sehen alles von Anfang an
select t_expect_error(format('select chat_add(%L, array[%L]::uuid[])', t_c(), :D), 'nur deine Kumpels');
select chat_add(t_c(), array[:C]::uuid[]);
select t_as(:C);
select t_assert((select count(*) from chat_messages where body = 'Hallo zusammen') = 1, 'Nachzügler sieht alles');
select t_as(:A); select chat_add(t_c(), array[:D]::uuid[]); select t_clear();

-- @Name: „@Alicia“ meint nicht Alice, ohne @ keine Nachricht aufs Handy
select t_as(:B);
select chat_send(t_c(), 'ganz ohne'); select t_assert(coalesce(t_q(:C), t_q(:D)) is null, 'still ohne @');
select chat_send(t_c(), 'hey @alicia, komm');
select t_assert(t_q(:D) like '💬 % in „Kneipen Runde“ | hey @alicia, komm' and t_q(:C) is null, 'Push nur an die Angesprochene: ' || coalesce(t_q(:D), '-'));
select t_assert((select mentions = array[:D]::uuid[] from chat_messages where body = 'hey @alicia, komm'), 'nur Alicia, nicht Alice');
select t_as(:D); select t_assert((chat_list()->0->>'pings')::int = 1, '@-Zähler');
select t_as(:B);
select chat_send(t_c(), 'mail an x@alicex.de');
select t_assert((select mentions = '{}' from chat_messages where body = 'mail an x@alicex.de'), 'kein Treffer mitten im Wort');
select chat_send(t_c(), '@alle los'); select t_assert((select cardinality(mentions) = 3 from chat_messages where body = '@alle los'), '@alle');

-- Nochmal senden nach Funkloch, leer, zu lang, zu schnell
select t_as(:A);
insert into t_ctx values ('n', gen_random_uuid()::text);
select chat_send(t_c(), 'einmal', null, (select v::uuid from t_ctx where k = 'n'));
select chat_send(t_c(), 'einmal', null, (select v::uuid from t_ctx where k = 'n'));
select t_assert((select count(*) from chat_messages where body = 'einmal') = 1, 'keine Doppelten');
select t_expect_error(format('select chat_send(%L, %L)', t_c(), E' \n '), 'leer');
select t_expect_error(format('select chat_send(%L, %L)', t_c(), repeat('x', 1001)), '1.000');

-- Antworten, Reaktionen, löschen
select t_as(:C);
select chat_send(t_c(), 'Antwort', t_msg('einmal'));
select t_assert((select data#>>'{re,text}' = 'einmal' and data#>>'{re,name}' = 'Alice' from chat_messages where body = 'Antwort'), 'Antwort mit Ausschnitt');
select chat_react(t_msg('einmal'), '🔥'); select chat_react(t_msg('einmal'), '😂');
select t_as(:B); select chat_react(t_msg('einmal'), '😂');
select t_assert((select reactions = jsonb_build_object('😂', jsonb_build_array(:C, :B)) from chat_messages where body = 'einmal'), 'eine Reaktion pro Nase');
select chat_react(t_msg('einmal'), '😂');
select t_assert((select reactions = jsonb_build_object('😂', jsonb_build_array(:C)) from chat_messages where body = 'einmal'), 'zurückgenommen');
select t_expect_error(format('select chat_react(%s, %L)', t_msg('einmal'), 'doof'), 'nicht als Reaktion');
select t_expect_error(format('select chat_delete(%s)', t_msg('einmal')), 'eigenen');
select t_as(:A); select chat_delete(t_msg('einmal'));
select t_assert((select count(*) from chat_messages where body = 'einmal') = 0 and (select not data->'re' ? 'text' from chat_messages where body = 'Antwort'), 'gelöscht, auch in der Antwort');

-- Fotos
select t_expect_error(format('select chat_photo(%L, %L, null, 10, 10)', t_c(), 'data:image/svg+xml;base64,PHN2Zz4='), 'kein gültiges Bild');
select t_expect_error(format('select chat_photo(%L, %L, null, 10, 10)', t_c(), 'data:image/jpeg;base64,/9j/' || repeat('A', 600000)), 'zu groß');
select chat_photo(t_c(), 'data:image/jpeg;base64,/9j/4AAQ', null, 10, 20, 'Prost');
select t_as(:C);
select t_assert((select img from chat_photos where msg_id = t_msg('Prost')) = 'data:image/jpeg;base64,/9j/4AAQ', 'Foto für alle im Chat');
select t_as(:A); insert into t_ctx values ('p', t_msg('Prost')::text); select chat_delete(t_msg('Prost'));
select t_assert((select count(*) from chat_photos) = 0, 'Foto mit gelöscht');

-- Spiel aus dem Chat
insert into t_ctx values ('g', create_group_game('duel', '{"variant":"six"}', null, 3));
select chat_game(t_c(), 'game', (select v::uuid from t_ctx where k = 'g'));
select t_expect_error(format('select chat_game(%L, %L, %L)', t_c(), 'game', (select v from t_ctx where k = 'g')), 'schon im Chat');
select t_as(:B);
select t_expect_error(format('select chat_game(%L, %L, %L)', t_c(), 'game', (select v from t_ctx where k = 'g')), 'nicht gefunden');
select t_assert(t_card()->>'game' = 'kniffel6' and jsonb_array_length(t_card()->'players') = 1, 'Karte steht');
select join_any(t_card()->>'code');
select t_assert(jsonb_array_length(t_card()->'players') = 2 and t_card()->>'status' = 'waiting', 'Karte zählt mit');
select t_expect_error(format('select chat_result(%L, %L, %L)', t_c(), 'game', (select v from t_ctx where k = 'g')), 'läuft noch');
select t_as(:A); select start_game((select v::uuid from t_ctx where k = 'g'));
select t_assert(t_card()->>'status' = 'playing', 'Karte: läuft');
select t_as(:B); select forfeit_game((select v::uuid from t_ctx where k = 'g'));
select t_assert(t_card()->>'status' = 'finished' and t_card()->'winners' = jsonb_build_array(:A), 'Karte: vorbei, Sieger');
select chat_result(t_c(), 'game', (select v::uuid from t_ctx where k = 'g'));
select t_assert((select data#>>'{list,0,name}' = 'Alice' and (data#>>'{list,0,win}')::boolean and (data#>>'{list,1,out}')::boolean from chat_messages where kind = 'result'), 'Ergebnis vom Server');
select t_expect_error(format('select chat_result(%L, %L, %L)', t_c(), 'game', (select v from t_ctx where k = 'g')), 'schon im Chat');
select t_as(:C); select t_expect_error(format('select chat_result(%L, %L, %L)', t_c(), 'game', (select v from t_ctx where k = 'g')), 'nicht gefunden');
-- Saal-Spiel: absagen = Karte abgesagt
select t_as(:A); insert into t_ctx values ('m', match_create('ships', 'live', '{"multi":true}', null, 4, 0));
select chat_game(t_c(), 'match', (select v::uuid from t_ctx where k = 'm'));
select t_assert((t_card()->>'multi')::boolean and (t_card()->>'max')::int = 4, 'Saal-Karte');
select match_leave((select v::uuid from t_ctx where k = 'm'));
select t_assert(t_card()->>'status' = 'aborted', 'abgesagt');
reset role; delete from matches where id = (select v::uuid from t_ctx where k = 'm'); set role authenticated;
select t_assert(t_card()->>'status' = 'gone', 'gelöscht');

-- Rechte: nur der Ersteller wirft raus und beendet; Rausgeworfene holt nur er zurück
select t_as(:B);
select t_expect_error(format('select chat_kick(%L, %L)', t_c(), :C), 'nur der Ersteller');
select t_expect_error(format('select chat_end(%L)', t_c()), 'nur der Ersteller');
select chat_rename(t_c(), 'Neue Runde');
select t_as(:A); select chat_kick(t_c(), :C);
select t_as(:C); select t_assert(chat_list() = '[]' and (select count(*) from chat_messages) = 0, 'rausgeworfen');
select t_as(:B); select t_expect_error(format('select chat_add(%L, array[%L]::uuid[])', t_c(), :C), 'rausgeworfen');
-- Ersteller geht, der Nächste übernimmt
select t_as(:A); select chat_leave(t_c()); select t_assert(chat_list() = '[]', 'gegangen');
select t_as(:B); select t_assert(chat_list()->0->>'owner' = :B, 'Nachfolger');
select chat_add(t_c(), array[:C]::uuid[]);
reset role; select t_assert((select kicked = '{}' from chats), 'zurückgeholt');

-- Zu schnell
set role authenticated; select t_as(:B);
reset role; update chat_messages set created_at = now() - interval '1 minute'; set role authenticated;
do $$ begin for i in 1..10 loop perform chat_send(t_c(), 'Spam ' || i); end loop; end $$;
select t_expect_error(format('select chat_send(%L, %L)', t_c(), 'noch eine'), 'Langsam');
reset role;

-- Aufräumen: bleibt, solange jemand online ist, und eine Stunde danach
update chats set created_at = now() - interval '5 hours'; delete from user_seen;
insert into user_seen(user_id, seen_at, is_on) values (:B, now() - interval '59 minutes', false), (:A, now(), true), (:C, now() - interval '3 hours', false);
select t_assert(chat_cleanup() = 0, 'noch keine Stunde her');
update user_seen set seen_at = now() - interval '61 minutes' where user_id = :B;
select t_assert(chat_cleanup() = 1, 'einer weg');
select t_assert(not exists (select 1 from chat_messages) and not exists (select 1 from chat_members), 'eine Stunde niemand da: weg, samt Nachrichten. Wer nicht drin ist, zählt nicht');
set role authenticated; select t_as(:A);
select chat_start(array[:B]::uuid[]); reset role;
delete from user_seen; select t_assert(chat_cleanup() = 0, 'frischer Chat bleibt');
-- Konto gelöscht: der andere bleibt, danach ist der Chat leer und weg
set role authenticated; select t_as(:A); select chat_start(array[:D]::uuid[]); select t_as(:D);
reset role; delete from auth.users where id = :D;
select t_assert((select count(*) from chats) = 2, 'Chat überlebt gelöschtes Konto');
delete from chats; delete from friendships where :A in (a, b) or :B in (a, b); delete from push_queue; delete from push_subs; delete from user_seen;
