-- Profilbild: kleines JPEG pro Person, alle Eingeloggten sehen es. Geschrieben wird nur über avatar_set
create table if not exists public.avatars (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  img text not null,
  at timestamptz not null default clock_timestamp()
);
alter table public.avatars enable row level security;
drop policy if exists avatars_read on public.avatars;
create policy avatars_read on public.avatars for select to authenticated using (true);
revoke all on public.avatars from public, anon, authenticated;
grant select on public.avatars to authenticated;

-- null = Bild entfernen. Die App schickt 256×256 (etwa 15 KB)
create or replace function public.avatar_set(p_img text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t timestamptz := clock_timestamp();
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if p_img is null then delete from avatars where user_id = me; return null; end if;
  if length(p_img) > 100000 then raise exception 'Das Bild ist zu groß'; end if;
  -- /9j/ = Anfang jeder JPEG-Datei
  if p_img !~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$' then raise exception 'Das ist kein gültiges Bild'; end if;
  insert into avatars(user_id, img, at) values (me, p_img, t) on conflict (user_id) do update set img = excluded.img, at = excluded.at;
  return t;
end $$;
revoke all on function public.avatar_set(text) from public, anon;
grant execute on function public.avatar_set(text) to authenticated;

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
  delete from avatars where user_id = me;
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
revoke all on function public.test_reset() from public, anon;
grant execute on function public.test_reset() to authenticated;
