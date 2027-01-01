-- Anzeigename ändern + alte offene Partien löschen
\set QUIET on
\set A '''00000000-0000-0000-0000-0000000000e1'''
\set B '''00000000-0000-0000-0000-0000000000e2'''
reset role;
insert into auth.users(id, email, raw_user_meta_data) values (:A, 'na@x', '{"username":"NameA"}'), (:B, 'nb@x', '{"username":"NameB"}');
set role authenticated;
select t_as(:A);
select zettel_create('00000000-0000-0000-0000-00000000aa01', '', '{}', jsonb_build_array(
  jsonb_build_object('id', :A, 'scores', '{}'::jsonb), jsonb_build_object('id', :B, 'scores', '{}'::jsonb)), 0);
select t_assert(set_display_name('  Jörg   der Große ') = 'Jörg der Große', 'Name wird aufgeräumt');
select t_assert((select display_name = 'Jörg der Große' and username = 'namea' from profiles where id = :A), 'Login-Name bleibt');
select t_assert((select players->0->>'name' = 'Jörg der Große' and players->1->>'name' = 'NameB' from zettel where id = '00000000-0000-0000-0000-00000000aa01'), 'Zettel zieht mit');
select t_expect_error($$select set_display_name('nameb')$$, 'schon vergeben');
select t_expect_error($$select set_display_name('ab')$$, '3–20');
-- Eigene Chat-Nachricht
select t_assert(set_phrase('  Ich  mach   euch platt! 😎 ') = 'Ich mach euch platt! 😎', 'eigene Nachricht aufgeräumt');
select t_assert((select phrase from profiles where id = auth.uid()) = 'Ich mach euch platt! 😎', 'eigene Nachricht');
select t_assert((select count(*) from profiles where phrase is not null) = 1, 'nur bei mir');
select t_expect_error($$select set_phrase(repeat('a', 81))$$, '80 Zeichen');
select t_expect_error($$update profiles set phrase = 'x' where id = auth.uid()$$, 'permission denied');
-- Profilbild
select t_assert(avatar_set('data:image/jpeg;base64,/9j/AAAA') is not null and avatar_set('data:image/jpeg;base64,/9j/BBBB==') is not null, 'Bild gespeichert und ersetzt');
select t_as(:B);
select t_assert((select img from avatars where user_id = :A) like '%BBBB==' and (select count(*) from avatars) = 1, 'andere sehen es');
select t_expect_error($$select avatar_set('data:image/svg+xml;base64,PHN2Zz4=')$$, 'kein gültiges Bild');
select t_expect_error($$select avatar_set('data:image/jpeg;base64,/9j/AA" onerror="x')$$, 'kein gültiges Bild');
select t_expect_error($$select avatar_set('data:image/jpeg;base64,/9j/' || repeat('A', 100000))$$, 'zu groß');
select t_expect_error($$delete from avatars$$, 'permission denied');
select t_expect_error($$insert into avatars(user_id, img) values (auth.uid(), 'x')$$, 'permission denied');
select t_as(:A);
select t_assert(avatar_set(null) is null, 'Bild entfernen');
select t_assert(not exists (select 1 from avatars), 'Bild weg');
select t_assert(set_phrase('  ') is null, 'leer');
select t_assert((select phrase from profiles where id = auth.uid()) is null, 'leer = weg');
select t_expect_error($$select set_display_name('...')$$, '3–20');
select t_expect_error($$select set_display_name('<b>hi</b>')$$, '3–20');
select t_expect_error($$select set_display_name(null)$$, '3–20');
select t_expect_error($$update profiles set display_name = 'X' where id = auth.uid()$$, 'permission denied');
select t_expect_error($$select cleanup_stale()$$, 'permission denied');
select t_as(:B);
select t_expect_error($$select set_display_name('Jörg der Große')$$, 'schon vergeben');
select t_expect_error($$select set_display_name('NAMEA')$$, 'schon vergeben');
select t_assert(username_taken('Jörg der Große') and username_taken('namea'), 'auch beim Registrieren vergeben');
select t_as(:A);
select t_assert(set_display_name('NameA') = 'NameA', 'zurück zum eigenen Login-Namen');

-- Aufräumen
create temp table t_alt as select
  create_game('solo', '{}', null) solo, create_group_game('async', '{}', array[:B]::uuid[]) async, create_group_game('duel', '{}', array[:B]::uuid[]) frisch,
  match_create('ships', 'async', '{}', array[:B]::uuid[], 2, 100) m, match_create('ships', 'async', '{}', null, 2, 50) lobby;
reset role;
select t_assert((select sum(coins) from profiles where id in (:A, :B)) = 750, 'Einsätze abgezogen');
update games set updated_at = now() - interval '8 days' where id in (select solo from t_alt union select async from t_alt);
update games set updated_at = now() - interval '6 days' where id in (select frisch from t_alt);
update matches set updated_at = now() - interval '8 days' where id in (select m from t_alt union select lobby from t_alt);
update zettel set updated_at = now() - interval '8 days' where id = '00000000-0000-0000-0000-00000000aa01';
create temp table t_fertig as select count(*) n from games where status = 'finished';
update games set updated_at = now() - interval '30 days' where status = 'finished';
select t_assert(cleanup_stale() = 5, '5 alte Partien weg');
select t_assert(not exists (select 1 from games, t_alt where id in (solo, async)) and exists (select 1 from games, t_alt where id = frisch), 'nur die alten Spiele');
select t_assert(not exists (select 1 from matches, t_alt where id in (m, lobby)), 'Saal-Partien weg');
select t_assert(not exists (select 1 from zettel where id = '00000000-0000-0000-0000-00000000aa01'), 'Zettel weg');
select t_assert((select count(*) from games where status = 'finished') = (select n from t_fertig), 'beendete Spiele bleiben');
select t_assert((select bool_and(coins = 500 and xp = 0) from profiles where id in (:A, :B)), 'Einsatz zurück, keine Belohnung');
select t_assert(cleanup_stale() = 0, 'nichts mehr zu tun');
delete from auth.users where id in (:A, :B);
