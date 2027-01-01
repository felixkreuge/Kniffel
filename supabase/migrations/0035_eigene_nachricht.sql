-- Eigene Chat-Nachricht: steht im Spiel immer vorne bei den fertigen Nachrichten. Leer = keine
alter table public.profiles add column if not exists phrase text;

create or replace function public.set_phrase(p_text text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t text := nullif(regexp_replace(trim(coalesce(p_text, '')), '\s+', ' ', 'g'), '');
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if length(t) > 80 then raise exception 'Höchstens 80 Zeichen'; end if;
  update profiles set phrase = t where id = me and phrase is distinct from t;
  return t;
end $$;
revoke all on function public.set_phrase(text) from public, anon;
grant execute on function public.set_phrase(text) to authenticated;

create or replace function public.test_reset() returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null or not is_test_account(me) then raise exception 'Nur für Testaccounts'; end if;
  select count(*) into n from user_seen s join profiles p on p.id = s.user_id
    where s.is_on and s.seen_at > now() - interval '1 minute' and not p.is_bot and not is_test_account(p.id);
  -- Nur Partien, in denen kein echter Spieler sitzt
  delete from games g where exists (select 1 from game_players x where x.game_id = g.id and x.user_id = me)
    and not exists (select 1 from game_players x join profiles p on p.id = x.user_id where x.game_id = g.id and not p.is_bot and not is_test_account(p.id));
  delete from matches m where exists (select 1 from match_players x where x.match_id = m.id and x.user_id = me)
    and not exists (select 1 from match_players x join profiles p on p.id = x.user_id where x.match_id = m.id and not p.is_bot and not is_test_account(p.id));
  delete from zettel z where me = any(z.members)
    and not exists (select 1 from unnest(z.members) u where not is_test_account(u));
  delete from friendships where me in (a, b);
  delete from coin_duels where (challenger = me and is_test_account(opponent)) or (opponent = me and is_test_account(challenger));
  delete from casino_sessions where user_id = me;
  delete from bear_bets where user_id = me;
  delete from jackpot_wins where user_id = me;
  delete from coin_log where user_id = me;
  delete from push_queue where user_id = me;
  delete from push_subs where user_id = me;
  delete from user_seen where user_id = me;
  update profiles set cup = 'hertha', dice = '{"preset":"hertha"}', background = 'hertha', gear = '{}', coins = 500, xp = 0, last_daily = null, phrase = null where id = me;
  delete from inventory where user_id = me;
  return n;
end $$;
