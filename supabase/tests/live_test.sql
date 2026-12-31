-- Live-Updates: nur die Beteiligten bekommen etwas, Geheimes steht nicht drin
\set QUIET on
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
reset role; delete from t_ctx; delete from realtime.messages;
create or replace function public.t_live(u uuid, t text) returns int language sql security definer as $$
  select count(*)::int from realtime.messages where topic = 'u-' || u and payload->>'table' = t $$;
create or replace function public.t_lclear() returns void language sql security definer as $$ delete from realtime.messages $$;
grant execute on function public.t_live(uuid, text), public.t_lclear() to authenticated;
set role authenticated;
select t_as(:A);
insert into t_ctx values ('g', create_group_game('async', '{}', array[:B]::uuid[]));
select t_assert(t_live(:B, 'game_players') > 0 and t_live(:C, 'game_players') = 0, 'Herausforderung nur an Beteiligte');
select t_lclear();
select async_roll((select v::uuid from t_ctx where k = 'g'));
select t_assert(t_live(:B, 'game_players') = 0, 'Wurf beim Unabhängig-Spielen wird nicht verschickt');
select async_score((select v::uuid from t_ctx where k = 'g'), 'chance');
select t_assert(t_live(:A, 'game_players') = 1 and t_live(:B, 'game_players') = 1, 'Eintrag einmal an jeden');
select t_as(:B); select forfeit_game((select v::uuid from t_ctx where k = 'g')); select t_as(:A);

select t_lclear();
insert into t_ctx values ('m', match_create('ships', 'live', '{}', array[:B]::uuid[], 2, 0));
select t_assert(t_live(:B, 'matches') > 0, 'Saal: Einladung kommt an');
reset role; delete from realtime.messages; set role authenticated;
select t_as(:A); select match_leave((select v::uuid from t_ctx where k = 'm'));
reset role;
select t_assert((select bool_and(payload->'row' = jsonb_build_object('id', (select v from t_ctx where k = 'm'))) from realtime.messages where payload->>'table' = 'matches'), 'Saal: nur die Nummer, kein Spielstand');
select t_assert((select max(n) = 1 from (select count(*) n from realtime.messages where payload->>'table' = 'matches' group by topic) x), 'Saal: ein Vorgang = eine Nachricht');
select t_assert((select bool_and(private) from realtime.messages), 'alles privat');

-- Kanal: nur der eigene
set role authenticated; select t_as(:A);
select set_config('realtime.topic', 'u-' || :A, false);
select t_assert((select count(*) > 0 from realtime.messages), 'eigener Kanal lesbar');
select set_config('realtime.topic', 'u-' || :B, false);
select t_assert((select count(*) = 0 from realtime.messages), 'fremder Kanal gesperrt');
select t_expect_error($$select live_send(auth.uid(), 'x', 'x', '{}')$$, 'permission denied');
-- Leserechte wie vorher
select t_as(:C);
select t_assert((select count(*) from games where id = (select v::uuid from t_ctx where k = 'g')) = 0 and (select count(*) from matches where id = (select v::uuid from t_ctx where k = 'm')) = 0, 'Fremde sehen nichts');
select t_assert((select count(*) from games) = (select count(distinct game_id) from game_players where user_id = :C), 'eigene Spiele sichtbar');
reset role;
