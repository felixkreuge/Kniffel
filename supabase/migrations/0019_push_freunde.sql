-- Push-Nachrichten („Du bist dran“), Online-Anzeige und Freundesliste
-- Ablauf Push: Trigger auf games/matches → push_notify → pg_net → Edge Function supabase/functions/push → Handy.
-- Wer die App gerade offen hat, bekommt nichts; war er doch schon weg, holt push_tick (jede Minute) das nach.
-- Ohne pg_net/Vault (lokale Tests) landet alles nur in push_queue.

-- ───────────── Wer ist gerade da? ─────────────
create table if not exists public.user_seen (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  seen_at timestamptz not null default now(),
  is_on boolean not null default true
);
alter table public.user_seen enable row level security;
revoke all on public.user_seen from anon, authenticated;

-- App offen: alle 20 s mit true, beim Weglegen einmal mit false
create or replace function public.seen_ping(p_on boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Nicht eingeloggt'; end if;
  insert into user_seen(user_id, seen_at, is_on) values (auth.uid(), now(), coalesce(p_on, true))
    on conflict (user_id) do update set seen_at = now(), is_on = excluded.is_on;
end $$;

create or replace function public.is_online(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_seen where user_id = u and is_on and seen_at > now() - interval '45 seconds')
$$;

-- ───────────── Geräte + Warteschlange ─────────────
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs(user_id);
-- Pro Spieler und Thema (tag) nur die neueste Nachricht; sent_at null = wartet noch
create table if not exists public.push_queue (
  user_id uuid not null references public.profiles(id) on delete cascade,
  tag text not null,
  title text not null,
  body text not null,
  url text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (user_id, tag)
);
alter table public.push_subs enable row level security;
alter table public.push_queue enable row level security;
revoke all on public.push_subs, public.push_queue from anon, authenticated;
do $$ begin
  -- die Edge Function räumt abgemeldete Geräte weg
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, delete on public.push_subs to service_role;
  end if;
end $$;

create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  -- nur echte Push-Dienste, sonst könnte man unseren Server beliebige Adressen aufrufen lassen
  if p_endpoint is null or length(p_endpoint) > 1000 or p_endpoint !~
    '^https://(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)/' then
    raise exception 'Unbekannter Push-Dienst'; end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}=*$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,40}=*$' then
    raise exception 'Ungültiger Schlüssel'; end if;
  insert into push_subs(endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  delete from push_subs where user_id = me and endpoint not in (select endpoint from push_subs where user_id = me order by created_at desc limit 8);
end $$;

create or replace function public.push_unsubscribe(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- Wirklich losschicken. pg_net sendet erst nach dem Commit, der Spielzug wartet also nicht darauf.
create or replace function public.push_dispatch(u uuid, p_tag text) returns void
language plpgsql security definer set search_path = public as $$
declare q push_queue; subs jsonb; k text; base text;
begin
  update push_queue set sent_at = now() where user_id = u and tag = p_tag returning * into q;
  if not found or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)) into subs from push_subs where user_id = u;
  if subs is null then return; end if;
  execute $q$select (select decrypted_secret from vault.decrypted_secrets where name = 'push_key'),
                    (select decrypted_secret from vault.decrypted_secrets where name = 'push_url')$q$ into k, base;
  if k is null or base is null then return; end if;
  execute 'select net.http_post($1, $2, ''{}''::jsonb, $3, 10000)' using base,
    jsonb_build_object('subs', subs, 'payload', jsonb_build_object('title', q.title, 'body', q.body, 'url', q.url, 'tag', q.tag)),
    jsonb_build_object('Content-Type', 'application/json', 'x-push-key', k);
end $$;

create or replace function public.push_notify(u uuid, p_tag text, p_title text, p_body text, p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if u is null or u = auth.uid() or not exists (select 1 from push_subs where user_id = u) then return; end if;
  -- pro Spielzug höchstens eine Nachricht zum selben Spiel (die erste ist die wichtigste)
  if exists (select 1 from push_queue where user_id = u and tag = p_tag and created_at = now()) then return; end if;
  insert into push_queue(user_id, tag, title, body, url) values (u, p_tag, p_title, p_body, p_url)
    on conflict (user_id, tag) do update set title = excluded.title, body = excluded.body, url = excluded.url, created_at = now(), sent_at = null;
  if not is_online(u) then perform push_dispatch(u, p_tag); end if;
end $$;

-- Jede Minute: wer beim Ereignis „da“ war, aber seitdem weg ist, bekommt die Nachricht jetzt
create or replace function public.push_tick() returns void
language plpgsql security definer set search_path = public as $$
declare q record;
begin
  -- war danach noch in der App: hat es gesehen
  delete from push_queue p using user_seen s where p.sent_at is null and s.user_id = p.user_id
    and s.is_on and s.seen_at > p.created_at + interval '30 seconds';
  for q in select user_id, tag from push_queue where sent_at is null and created_at < now() - interval '40 seconds' for update skip locked loop
    perform push_dispatch(q.user_id, q.tag);
  end loop;
  delete from push_queue where sent_at < now() - interval '1 day';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where end_time < now() - interval ''1 day''';
  end if;
end $$;

-- Probe-Nachricht an sich selbst
create or replace function public.push_test() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if not exists (select 1 from push_subs where user_id = me) then raise exception 'Push ist auf keinem Gerät an'; end if;
  if exists (select 1 from push_queue where user_id = me and tag = 'test' and created_at > now() - interval '10 seconds') then
    raise exception 'Kurz warten, dann nochmal'; end if;
  insert into push_queue(user_id, tag, title, body, url) values (me, 'test', '🔔 Klappt!', 'So sagt dir Kniffel Bescheid, wenn du dran bist.', '/')
    on conflict (user_id, tag) do update set created_at = now(), sent_at = null;
  perform push_dispatch(me, 'test');
end $$;

-- ───────────── Texte ─────────────
create or replace function public.push_say(u uuid, p_kind text, p_game text, p_others text, p_turn boolean, p_result text, p_tag text, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare a text := coalesce((select display_name from profiles where id = auth.uid()), 'Dein Kumpel'); mine text := case when p_turn then ' · Du bist dran' else '' end;
begin
  case p_kind
    when 'challenge' then perform push_notify(u, p_tag, '⚔️ ' || a || ' fordert dich heraus', p_game || mine, p_url);
    when 'start' then perform push_notify(u, p_tag, '🎲 Los geht’s!', p_game || ' mit ' || p_others || mine, p_url);
    when 'turn' then perform push_notify(u, p_tag, '🎲 Du bist dran!', p_game || ' gegen ' || p_others, p_url);
    when 'done' then perform push_notify(u, p_tag, '⏳ ' || a || ' ist fertig', p_game || ' · Jetzt bist du gefragt', p_url);
    when 'end' then perform push_notify(u, p_tag, '🏁 Spiel vorbei', p_game || ' · ' || p_result, p_url);
    when 'paper' then perform push_notify(u, p_tag, '📝 Stimmt der Zettel?', a || ' hat euren Zettel geschickt', '/');
  end case;
end $$;

-- ───────────── Kniffel ─────────────
create or replace function public.push_game(p_game uuid, u uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare gr games; others text; res text; t boolean;
begin
  select * into gr from games where id = p_game;
  if not found then return; end if;
  select string_agg(p.display_name, ', ' order by gp.seat) into others from game_players gp join profiles p on p.id = gp.user_id where gp.game_id = p_game and gp.user_id <> u;
  t := gr.status = 'playing' and (gr.current_player = u or gr.mode = 'async');
  res := case when gr.winner = u then 'Du hast gewonnen! 🏆' when gr.winner is null then 'Unentschieden'
    else (select display_name from profiles where id = gr.winner) || ' gewinnt' end;
  perform push_say(u, p_kind, case when gr.rules->>'variant' = 'six' then '6er-Kniffel' else 'Kniffel' end, coalesce(others, '?'), t, res, 'game-' || p_game, '/game/' || p_game);
end $$;

create or replace function public.push_on_game_player() returns trigger
language plpgsql security definer set search_path = public as $$
declare gr games;
begin
  select * into gr from games where id = new.game_id;
  if new.user_id is distinct from auth.uid() then
    if gr.mode = 'paper' and gr.status = 'waiting' then perform push_game(new.game_id, new.user_id, 'paper');
    elsif gr.mode in ('duel', 'async') and gr.status = 'playing' then perform push_game(new.game_id, new.user_id, 'challenge'); end if;
  end if;
  return null;
exception when others then raise warning 'Push: %', sqlerrm; return null; -- Push darf nie ein Spiel aufhalten
end $$;

create or replace function public.push_on_game() returns trigger
language plpgsql security definer set search_path = public as $$
declare gr games; p record;
begin
  select * into gr from games where id = new.id;
  if not found then return null; end if;
  -- Überholtes nicht mehr nachschicken
  delete from push_queue where tag = 'game-' || new.id and sent_at is null and created_at < now()
    and (gr.status <> 'playing' or (gr.mode = 'duel' and user_id is distinct from gr.current_player));
  for p in select * from game_players where game_id = new.id and not forfeited loop
    if old.status = 'waiting' and new.status = 'playing' then perform push_game(new.id, p.user_id, 'start');
    elsif new.status = 'finished' and old.status = 'playing' then perform push_game(new.id, p.user_id, 'end');
    elsif gr.status <> 'playing' then null;
    elsif gr.mode = 'duel' and gr.current_player = p.user_id and old.current_player is distinct from new.current_player then
      perform push_game(new.id, p.user_id, 'turn');
    elsif gr.mode = 'async' and new.last_move->>'type' = 'async_done'
      and (select count(*) from jsonb_object_keys(p.scores)) < cardinality(kniffel_cats(gr.rules)) then
      perform push_game(new.id, p.user_id, 'done');
    end if;
  end loop;
  return null;
exception when others then raise warning 'Push: %', sqlerrm; return null;
end $$;

-- ───────────── Spielesaal ─────────────
create or replace function public.push_match(p_match uuid, u uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; others text; res text; t boolean;
begin
  select * into m from matches where id = p_match;
  if not found or m.vs_bot then return; end if;
  select string_agg(p.display_name, ', ' order by mp.seat) into others from match_players mp join profiles p on p.id = mp.user_id where mp.match_id = p_match and mp.user_id <> u;
  t := m.status = 'playing' and coalesce(m.turn = u, false);
  res := case when u = any(m.winners) then 'Du hast gewonnen! 🏆' when coalesce(cardinality(m.winners), 0) = 0 then 'Kein Sieger'
    else (select string_agg(display_name, ', ') from profiles where id = any(m.winners)) || ' gewinnt' end;
  perform push_say(u, p_kind, case m.game when 'ships' then 'Schiffe versenken' when 'schocken' then 'Schocken' when 'maumau' then 'Mau-Mau'
    when 'slf' then 'Stadt Land Fluss' else m.game end, coalesce(others, '?'), t, res, 'match-' || p_match, '/match/' || p_match);
end $$;

create or replace function public.push_on_match_player() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from auth.uid() and exists (select 1 from matches where id = new.match_id and status = 'playing' and not vs_bot) then
    perform push_match(new.match_id, new.user_id, 'challenge');
  end if;
  return null;
exception when others then raise warning 'Push: %', sqlerrm; return null;
end $$;

create or replace function public.push_on_match() returns trigger
language plpgsql security definer set search_path = public as $$
declare m matches; p record;
begin
  select * into m from matches where id = new.id;
  if not found or m.vs_bot then return null; end if;
  delete from push_queue where tag = 'match-' || new.id and sent_at is null and created_at < now()
    and (m.status <> 'playing' or (m.turn is not null and user_id <> m.turn));
  for p in select * from match_players where match_id = new.id and not forfeited and not is_bot loop
    if old.status = 'waiting' and new.status = 'playing' then perform push_match(new.id, p.user_id, 'start');
    elsif new.status = 'finished' and old.status = 'playing' then perform push_match(new.id, p.user_id, 'end');
    elsif m.status = 'playing' and m.turn = p.user_id and old.turn is distinct from new.turn then perform push_match(new.id, p.user_id, 'turn');
    end if;
  end loop;
  return null;
exception when others then raise warning 'Push: %', sqlerrm; return null;
end $$;

-- Erst am Ende der Transaktion: dann stehen alle Mitspieler und der Startspieler fest
drop trigger if exists push_game_player on public.game_players;
create constraint trigger push_game_player after insert on public.game_players deferrable initially deferred
  for each row execute function public.push_on_game_player();
drop trigger if exists push_game on public.games;
create constraint trigger push_game after update on public.games deferrable initially deferred
  for each row when (new.mode in ('duel', 'async') and (old.status is distinct from new.status or old.current_player is distinct from new.current_player
    or (new.last_move->>'type' = 'async_done' and old.last_move is distinct from new.last_move)))
  execute function public.push_on_game();
drop trigger if exists push_match_player on public.match_players;
create constraint trigger push_match_player after insert on public.match_players deferrable initially deferred
  for each row execute function public.push_on_match_player();
drop trigger if exists push_match on public.matches;
create constraint trigger push_match after update on public.matches deferrable initially deferred
  for each row when (not new.vs_bot and (old.status is distinct from new.status or old.turn is distinct from new.turn))
  execute function public.push_on_match();

-- ───────────── Freunde ─────────────
-- Ein Eintrag pro Paar (a < b). Anfrage → Annahme; online sieht man sich erst als Freunde.
create table if not exists public.friendships (
  a uuid not null references public.profiles(id) on delete cascade,
  b uuid not null references public.profiles(id) on delete cascade,
  asked_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (a, b),
  check (a < b and asked_by in (a, b))
);
create index if not exists friendships_b on public.friendships(b);
create index if not exists friendships_asked on public.friendships(asked_by);
alter table public.friendships enable row level security;
drop policy if exists friendships_read on public.friendships;
create policy friendships_read on public.friendships for select to authenticated using ((select auth.uid()) in (a, b));
revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

-- Anfragen. Hat der andere schon gefragt, seid ihr sofort Freunde. Ergebnis: 'asked' | 'friends'
create or replace function public.friend_add(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); f friendships; n text;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if p_user is null or p_user = me then raise exception 'Mit dir selbst bist du schon befreundet 😄'; end if;
  if not exists (select 1 from profiles where id = p_user and not is_bot) then raise exception 'Spieler nicht gefunden'; end if;
  if (select count(*) from friendships where asked_by = me and accepted_at is null) >= 30 then raise exception 'Zu viele offene Anfragen'; end if;
  select display_name into n from profiles where id = me;
  insert into friendships(a, b, asked_by) values (least(me, p_user), greatest(me, p_user), me) on conflict do nothing;
  if found then
    perform push_notify(p_user, 'friend-' || me, '👥 ' || n || ' will dein Kumpel sein', 'Tippen und annehmen', '/?kumpels');
    return 'asked';
  end if;
  select * into f from friendships where a = least(me, p_user) and b = greatest(me, p_user) for update;
  if f.accepted_at is not null then return 'friends'; end if;
  if f.asked_by = me then return 'asked'; end if;
  update friendships set accepted_at = now() where a = f.a and b = f.b;
  perform push_notify(p_user, 'friend-' || me, '🤝 ' || n || ' ist jetzt dein Kumpel', 'Gleich mal herausfordern?', '/?kumpels');
  return 'friends';
end $$;

-- Ablehnen, zurückziehen oder Freundschaft beenden
create or replace function public.friend_remove(p_user uuid) returns void
language sql security definer set search_path = public as $$
  delete from friendships where a = least(auth.uid(), p_user) and b = greatest(auth.uid(), p_user)
$$;

create or replace function public.friends_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name,
      'status', case when f.accepted_at is not null then 'friend' when f.asked_by = auth.uid() then 'out' else 'in' end,
      'online', f.accepted_at is not null and is_online(p.id),
      'seen', case when f.accepted_at is not null then s.seen_at end)
    order by (f.accepted_at is not null and is_online(p.id)) desc, s.seen_at desc nulls last, p.display_name), '[]'::jsonb)
  from friendships f
  join profiles p on p.id = case when f.a = auth.uid() then f.b else f.a end
  left join user_seen s on s.user_id = p.id
  where auth.uid() in (f.a, f.b)
$$;

-- ───────────── Rechte + Zeitplan ─────────────
do $$ declare f text; begin
  foreach f in array array['is_online(uuid)', 'push_dispatch(uuid,text)', 'push_notify(uuid,text,text,text,text)', 'push_tick()',
    'push_say(uuid,text,text,text,boolean,text,text,text)', 'push_game(uuid,uuid,text)', 'push_match(uuid,uuid,text)',
    'push_on_game_player()', 'push_on_game()', 'push_on_match_player()', 'push_on_match()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['seen_ping(boolean)', 'push_subscribe(text,text,text)', 'push_unsubscribe(text)', 'push_test()',
    'friend_add(uuid)', 'friend_remove(uuid)', 'friends_list()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friendships') then
    alter publication supabase_realtime add table public.friendships;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $c$select cron.schedule('push-tick', '* * * * *', 'select public.push_tick()')$c$;
  end if;
end $$;
