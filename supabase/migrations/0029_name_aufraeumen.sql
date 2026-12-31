-- 1) Anzeigename ändern (der Login-Name bleibt)  2) Offene Partien nach einer Woche Stillstand löschen

-- Vergeben ist ein Name, wenn ihn jemand als Login- oder als Anzeigename hat
create or replace function public.username_taken(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where username = lower(trim(p_username)) or lower(display_name) = lower(trim(p_username)))
$$;

create or replace function public.set_display_name(p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if n !~ '^[A-Za-z0-9ÄÖÜäöüß_. -]{3,20}$' or n !~ '[A-Za-z0-9ÄÖÜäöüß]' then
    raise exception 'Name: 3–20 Zeichen, nur Buchstaben, Zahlen, Leerzeichen, _ . -';
  end if;
  perform pg_advisory_xact_lock(hashtext('display_name')); -- zwei gleichzeitig: nur einer bekommt den Namen
  if exists (select 1 from profiles where id <> me and (username = lower(n) or lower(display_name) = lower(n))) then
    raise exception 'Der Name ist schon vergeben';
  end if;
  update profiles set display_name = n where id = me and display_name <> n;
  -- Auf offenen geteilten Zetteln steht der Name als Kopie
  if found then
    update zettel z set rev = rev + 1, players = (select jsonb_agg(case when x->>'id' = me::text then x || jsonb_build_object('name', n) else x end order by i)
        from jsonb_array_elements(z.players) with ordinality t(x, i))
      where me = any(members) and status = 'open';
  end if;
  return n;
end $$;
revoke all on function public.set_display_name(text) from public, anon;
grant execute on function public.set_display_name(text) to authenticated;

-- Ganz weg, egal bei welchem Stand: kein Sieger, keine Statistik. Einsätze gehen vorher an alle zurück.
create or replace function public.cleanup_stale() returns int
language plpgsql security definer set search_path = public as $$
declare alt timestamptz := now() - interval '7 days'; m uuid; n int := 0; k int;
begin
  delete from games where status in ('waiting', 'playing') and updated_at < alt;
  get diagnostics k = row_count; n := n + k;
  for m in select id from matches where status in ('waiting', 'playing') and updated_at < alt for update skip locked loop
    perform match_abort(m, 'stale');
    delete from matches where id = m;
    n := n + 1;
  end loop;
  delete from zettel where status = 'open' and updated_at < alt;
  get diagnostics k = row_count;
  return n + k;
end $$;
revoke all on function public.cleanup_stale() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $c$select cron.schedule('cleanup-stale', '23 * * * *', 'select public.cleanup_stale()')$c$;
  end if;
end $$;
