-- E2E-Tests laufen nur noch mit drei festen Accounts (e2eTest1 bis e2eTest3), siehe e2e/helpers.ts.
-- test_reset setzt den eigenen Testaccount auf Anfang. Für alle anderen gesperrt.
create or replace function public.is_test_account(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p_id and username in ('e2etest1', 'e2etest2', 'e2etest3'))
$$;

-- Antwort: wie viele echte Leute gerade in der App sind (dann laufen keine Tests)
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
  update profiles set cup = 'hertha', dice = '{"preset":"hertha"}', background = 'hertha', gear = '{}', coins = 500, xp = 0, last_daily = null where id = me;
  delete from inventory where user_id = me;
  return n;
end $$;
revoke all on function public.is_test_account(uuid) from public, anon, authenticated;
revoke all on function public.test_reset() from public, anon;
grant execute on function public.test_reset() to authenticated;
