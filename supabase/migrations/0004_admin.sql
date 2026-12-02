-- Admin: Coins an Spieler verteilen (nur für Admins, Flag ist vom Client nicht änderbar)
alter table public.profiles add column if not exists is_admin boolean not null default false;
update public.profiles set is_admin = true where username = 'felix';

create or replace function public.admin_players() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce((select is_admin from profiles where id = auth.uid()), false) then raise exception 'Nur für Admins'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'username', username, 'name', display_name,
    'coins', coins, 'xp', xp, 'level', level_for(xp), 'admin', is_admin) order by display_name), '[]'::jsonb) from profiles);
end $$;

create or replace function public.admin_grant(p_user uuid, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int;
begin
  if not coalesce((select is_admin from profiles where id = me), false) then raise exception 'Nur für Admins'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 1000000 then raise exception 'Ungültiger Betrag'; end if;
  update profiles set coins = greatest(0, coins + p_amount) where id = p_user returning coins into bal;
  if bal is null then raise exception 'Spieler nicht gefunden'; end if;
  insert into coin_log(user_id, amount, reason, meta) values (p_user, p_amount, 'admin', jsonb_build_object('by', me));
  return jsonb_build_object('coins', bal);
end $$;

revoke all on function public.admin_players() from public, anon;
revoke all on function public.admin_grant(uuid, int) from public, anon;
grant execute on function public.admin_players() to authenticated;
grant execute on function public.admin_grant(uuid, int) to authenticated;
