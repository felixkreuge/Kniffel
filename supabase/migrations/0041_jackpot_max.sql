-- Jackpot: höchstens einmal am Tag pro Person (Berliner Zeit), startet bei 0, Verluste füllen ihn, bei 5.000 ist er voll. Was darüber geht, behält die Bank
alter table public.casino_jackpot alter column pot set default 0;

create or replace function public.jackpot_feed() returns trigger
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Berlin')::date; up bigint; lost bigint;
begin
  if is_test_account(new.user_id) then return null; end if;
  perform 1 from casino_jackpot where id = 1 for update; -- immer zuerst der Topf, sonst Deadlock-Gefahr
  select plus into up from casino_day where user_id = new.user_id and day = d;
  up := coalesce(up, 0) + new.amount;
  lost := greatest(0, -up);
  insert into casino_day(user_id, day, plus) values (new.user_id, d, greatest(0, up))
    on conflict (user_id) do update set day = excluded.day, plus = excluded.plus;
  if lost > 0 then update casino_jackpot set pot = least(5000, pot + lost), updated_at = now() where id = 1; end if;
  return null;
end $$;

create or replace function public.jackpot_tick(p_user uuid, p_bet int, p_game text) returns int
language plpgsql security definer set search_path = public as $$
declare pot_now int;
begin
  if random() >= p_bet / 300000.0 or is_test_account(p_user) then return 0; end if;
  select pot into pot_now from casino_jackpot where id = 1 for update;
  pot_now := least(pot_now, 5000);
  -- heute schon geknackt: erst morgen wieder. Nach der Sperre auf den Topf geprüft, damit zwei Runden gleichzeitig nicht beide zählen
  if exists (select 1 from jackpot_wins where user_id = p_user and (created_at at time zone 'Europe/Berlin')::date = (clock_timestamp() at time zone 'Europe/Berlin')::date) then return 0; end if;
  if coalesce(pot_now, 0) <= 0 then return 0; end if; -- leerer Topf: nichts zu knacken
  update casino_jackpot set pot = 0, updated_at = now() where id = 1;
  update profiles set coins = coins + pot_now where id = p_user;
  insert into coin_log(user_id, amount, reason, meta) values (p_user, pot_now, 'jackpot', jsonb_build_object('game', p_game));
  insert into jackpot_wins(user_id, amount, game) values (p_user, pot_now, p_game);
  return pot_now;
end $$;

update public.casino_jackpot set pot = 5000, updated_at = now() where pot > 5000;
revoke all on function public.jackpot_tick(uuid,int,text) from public, anon, authenticated;
revoke all on function public.jackpot_feed() from public, anon, authenticated;
