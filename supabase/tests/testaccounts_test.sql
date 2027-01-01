-- Zurücksetzen der drei festen Testaccounts: räumt nur eigene Testdaten weg, nie etwas mit echten Leuten
\set QUIET on
\set A '''00000000-0000-0000-0000-00000000000a'''
\set T1 '''00000000-0000-0000-0000-0000000000e1'''
\set T2 '''00000000-0000-0000-0000-0000000000e2'''
reset role;
insert into auth.users(id, email, raw_user_meta_data) values (:T1, 'e2etest1@x', '{"username":"e2eTest1"}'), (:T2, 'e2etest2@x', '{"username":"e2eTest2"}');
delete from user_seen;
insert into user_seen(user_id) values (:A), (:T2);
update profiles set coins = 7, xp = 999, last_daily = current_date where id in (:T1, :T2);
insert into friendships(a, b, asked_by) values (least(:T1::uuid, :A::uuid), greatest(:T1::uuid, :A::uuid), :T1);
create temp table vorher as select (select count(*) from games) g, (select coins from profiles where id = :A) c;

set role authenticated;
select t_as(:A);
select t_expect_error('select test_reset()', 'Nur für Testaccounts');
select t_expect_error('select is_test_account(auth.uid())', 'permission denied');
select t_as(:T1);
select create_group_game('duel', '{}', array[:T2]::uuid[]);
select create_group_game('duel', '{}', array[:A]::uuid[]);
select create_game('solo', '{}', null);
reset role; insert into friendships(a, b, asked_by, accepted_at) values (:T1, :T2, :T1, now()); set role authenticated; select t_as(:T1);
select chat_start(array[:T2]::uuid[], 'Testchat');
select t_assert(test_reset() = 1, 'zählt nur echte Leute, die online sind');
reset role;
select t_assert((select count(*) from games) = (select g + 1 from vorher), 'Testspiele weg, Spiel mit echtem Spieler bleibt');
select t_assert((select coins = 500 and xp = 0 and last_daily is null from profiles where id = :T1), 'Testaccount auf Anfang');
select t_assert((select coins = 7 from profiles where id = :T2), 'anderer Testaccount unberührt');
select t_assert((select coins from profiles where id = :A) = (select c from vorher), 'echter Spieler unberührt');
select t_assert(not exists (select 1 from chats where name = 'Testchat'), 'Testchat weg');
select t_assert(not exists (select 1 from friendships where :T1 in (a, b)), 'Freundschaft weg');
delete from auth.users where id in (:T1, :T2);
