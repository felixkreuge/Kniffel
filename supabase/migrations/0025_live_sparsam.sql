-- Live-Updates sparsam: Statt dass die Datenbank jede Änderung für jedes offene Handy einzeln prüft (postgres_changes),
-- schickt ein Trigger sie nur an die Leute, die es betrifft: ein privater Kanal pro Person, „u-<id>“ (Client: src/lib/live.ts).
do $$ begin
  if to_regclass('realtime.messages') is not null then
    drop policy if exists eigener_kanal on realtime.messages;
    create policy eigener_kanal on realtime.messages for select to authenticated
      using (extension = 'broadcast' and (select realtime.topic()) = 'u-' || (select auth.uid())::text);
  end if;
end $$;

create or replace function public.live_send(p_user uuid, p_table text, p_op text, p_row jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform realtime.send(jsonb_build_object('table', p_table, 'op', p_op, 'row', p_row), 'db', 'u-' || p_user, true);
end $$;

-- Kniffel: Spielstand an alle am Tisch
create or replace function public.live_on_game() returns trigger
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select user_id from game_players where game_id = new.id loop
    perform live_send(u, 'games', 'UPDATE', to_jsonb(new));
  end loop;
  return null;
end $$;
create or replace function public.live_on_game_player() returns trigger
language plpgsql security definer set search_path = public as $$
declare u uuid; r game_players;
begin
  if tg_op = 'DELETE' then
    perform live_send(old.user_id, 'game_players', 'DELETE', jsonb_build_object('game_id', old.game_id, 'user_id', old.user_id));
    return null;
  end if;
  r := new;
  -- Würfe beim Unabhängig-Spielen gehen nur den Werfer an, der hat sie schon aus der Antwort
  if tg_op = 'UPDATE' and (new.scores, new.total, new.kniffel_bonus, new.forfeited, new.reward) is not distinct from (old.scores, old.total, old.kniffel_bonus, old.forfeited, old.reward) then return null; end if;
  for u in select user_id from game_players where game_id = r.game_id loop
    perform live_send(u, 'game_players', tg_op, to_jsonb(r));
  end loop;
  return null;
end $$;

-- Spielesaal: nur „da ist was neu“, einmal pro Person und Vorgang. Den Stand holt sich jeder selbst (Geheimes bleibt so geheim)
create or replace function public.live_match(p_user uuid, p_match uuid, p_op text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := p_match || ':' || p_user || ';'; s text := coalesce(current_setting('kniffel.live', true), '');
begin
  if position(k in s) > 0 or exists (select 1 from profiles where id = p_user and is_bot) then return; end if;
  perform set_config('kniffel.live', s || k, true);
  perform live_send(p_user, 'matches', p_op, jsonb_build_object('id', p_match));
end $$;
create or replace function public.live_on_match() returns trigger
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select user_id from match_players where match_id = new.id loop perform live_match(u, new.id, tg_op); end loop;
  return null;
end $$;
create or replace function public.live_on_match_player() returns trigger
language plpgsql security definer set search_path = public as $$
declare u uuid; r match_players := case when tg_op = 'DELETE' then old else new end;
begin
  for u in select user_id from match_players where match_id = r.match_id union select r.user_id loop perform live_match(u, r.match_id, tg_op); end loop;
  return null;
end $$;
create or replace function public.live_on_match_private() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform live_match(new.user_id, new.match_id, tg_op); return null; end $$;

create or replace function public.live_on_zettel() returns trigger
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select unnest(new.members) loop perform live_send(u, 'zettel', tg_op, to_jsonb(new)); end loop;
  return null;
end $$;
create or replace function public.live_on_friend() returns trigger
language plpgsql security definer set search_path = public as $$
declare r friendships := case when tg_op = 'DELETE' then old else new end;
begin
  perform live_send(r.a, 'friendships', tg_op, '{}'); perform live_send(r.b, 'friendships', tg_op, '{}');
  return null;
end $$;
create or replace function public.live_on_duel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform live_send(new.challenger, 'coin_duels', tg_op, to_jsonb(new)); perform live_send(new.opponent, 'coin_duels', tg_op, to_jsonb(new));
  return null;
end $$;
create or replace function public.live_on_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform live_send(new.id, 'profiles', 'UPDATE', to_jsonb(new)); return null; end $$;
-- Jackpot geknackt: an alle, die gerade in der App sind
create or replace function public.live_on_jackpot() returns trigger
language plpgsql security definer set search_path = public as $$
declare u uuid; n text;
begin
  select display_name into n from profiles where id = new.user_id;
  for u in select user_id from user_seen where is_on and seen_at > now() - interval '2 minutes' union select new.user_id loop
    perform live_send(u, 'jackpot_wins', 'INSERT', jsonb_build_object('user_id', new.user_id, 'amount', new.amount, 'name', n));
  end loop;
  return null;
end $$;

drop trigger if exists live_game on public.games;
create trigger live_game after update on public.games for each row execute function public.live_on_game();
drop trigger if exists live_game_player on public.game_players;
create trigger live_game_player after insert or update or delete on public.game_players for each row execute function public.live_on_game_player();
drop trigger if exists live_match on public.matches;
create trigger live_match after update on public.matches for each row execute function public.live_on_match();
drop trigger if exists live_match_player on public.match_players;
create trigger live_match_player after insert or update or delete on public.match_players for each row execute function public.live_on_match_player();
drop trigger if exists live_match_private on public.match_private;
create trigger live_match_private after insert or update on public.match_private for each row execute function public.live_on_match_private();
drop trigger if exists live_zettel on public.zettel;
create trigger live_zettel after insert or update on public.zettel for each row execute function public.live_on_zettel();
drop trigger if exists live_friend on public.friendships;
create trigger live_friend after insert or update or delete on public.friendships for each row execute function public.live_on_friend();
drop trigger if exists live_duel on public.coin_duels;
create trigger live_duel after insert or update on public.coin_duels for each row execute function public.live_on_duel();
drop trigger if exists live_profile on public.profiles;
create trigger live_profile after update on public.profiles for each row when (old.* is distinct from new.* and not new.is_bot) execute function public.live_on_profile();
drop trigger if exists live_jackpot on public.jackpot_wins;
create trigger live_jackpot after insert on public.jackpot_wins for each row execute function public.live_on_jackpot();

do $$ declare f text; begin
  foreach f in array array['live_send(uuid,text,text,jsonb)','live_match(uuid,uuid,text)','live_on_game()','live_on_game_player()','live_on_match()','live_on_match_player()',
    'live_on_match_private()','live_on_zettel()','live_on_friend()','live_on_duel()','live_on_profile()','live_on_jackpot()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- Leserechte: einmal „meine Spiele“ holen statt für jede Zeile einzeln nachzusehen. Wer was sieht, bleibt gleich.
create or replace function public.my_games() returns setof uuid
language sql stable security definer set search_path = public as $$ select game_id from game_players where user_id = auth.uid() $$;
create or replace function public.my_matches() returns setof uuid
language sql stable security definer set search_path = public as $$ select match_id from match_players where user_id = auth.uid() $$;
revoke all on function public.my_games() from public, anon;
revoke all on function public.my_matches() from public, anon;
grant execute on function public.my_games() to authenticated;
grant execute on function public.my_matches() to authenticated;
alter policy games_read on public.games using (id in (select my_games()));
alter policy players_read on public.game_players using (game_id in (select my_games()));
alter policy matches_read on public.matches using (id in (select my_matches()));
alter policy mplayers_read on public.match_players using (match_id in (select my_matches()));

-- Die App meldet sich nur noch alle 30 statt 20 Sekunden
create or replace function public.is_online(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_seen where user_id = u and is_on and seen_at > now() - interval '65 seconds')
$$;
