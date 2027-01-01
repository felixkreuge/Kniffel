-- Gruppenchat: spontane Runde unter Kumpels. Er lebt, solange jemand aus dem Chat online ist, und noch eine Stunde danach.
-- Gelesen wird per RLS (nur wer drin ist), geschrieben nur über die Funktionen hier.
create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  name text,                                       -- leer = Namen der Leute
  owner uuid references public.profiles(id) on delete set null,
  kicked uuid[] not null default '{}',             -- rausgeworfen: kann nur der Ersteller zurückholen
  created_at timestamptz not null default now()
);
create table if not exists public.chat_members (
  chat_id uuid not null references public.chats(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default clock_timestamp(),
  read_id bigint not null default 0,
  primary key (chat_id, user_id)
);
create index if not exists chat_members_user on public.chat_members(user_id);
create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references public.chats(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,                              -- für Leute, die nicht mehr drin sind
  kind text not null check (kind in ('text', 'photo', 'game', 'result', 'sys')),
  body text,
  reply_to bigint,
  data jsonb not null default '{}'::jsonb,
  reactions jsonb not null default '{}'::jsonb,    -- {"🔥": [Spieler, …]}, jeder höchstens eine
  mentions uuid[] not null default '{}',
  gone boolean not null default false,
  nonce uuid,                                      -- vom Handy: nochmal senden nach Funkloch gibt keine Doppelten
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_chat on public.chat_messages(chat_id, id);
create unique index if not exists chat_messages_nonce on public.chat_messages(user_id, nonce) where nonce is not null;
create index if not exists chat_messages_card on public.chat_messages((data->>'id')) where kind = 'game';
-- Fotos getrennt, damit sie nur geladen werden, wenn sie jemand sieht
create table if not exists public.chat_photos (
  msg_id bigint primary key references public.chat_messages(id) on delete cascade,
  chat_id uuid not null references public.chats(id) on delete cascade,
  img text not null
);
create index if not exists chat_photos_chat on public.chat_photos(chat_id, msg_id);

create or replace function public.my_chats() returns setof uuid
language sql stable security definer set search_path = public as $$ select chat_id from chat_members where user_id = auth.uid() $$;
revoke all on function public.my_chats() from public, anon;
grant execute on function public.my_chats() to authenticated;

alter table public.chats enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_photos enable row level security;
drop policy if exists chats_read on public.chats;
create policy chats_read on public.chats for select to authenticated using (id in (select my_chats()));
drop policy if exists chat_members_read on public.chat_members;
create policy chat_members_read on public.chat_members for select to authenticated using (chat_id in (select my_chats()));
drop policy if exists chat_messages_read on public.chat_messages;
create policy chat_messages_read on public.chat_messages for select to authenticated using (chat_id in (select my_chats()));
drop policy if exists chat_photos_read on public.chat_photos;
create policy chat_photos_read on public.chat_photos for select to authenticated using (chat_id in (select my_chats()));
revoke all on public.chats, public.chat_members, public.chat_messages, public.chat_photos from public, anon, authenticated;
grant select on public.chats, public.chat_members, public.chat_messages, public.chat_photos to authenticated;

-- ── Live: Nachrichten an alle im Chat (Fotos holt sich jeder selbst) ──
create or replace function public.live_on_chat_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select user_id from chat_members where chat_id = new.chat_id loop
    perform live_send(u, 'chat_messages', tg_op, to_jsonb(new));
  end loop;
  return null;
end $$;
drop trigger if exists live_chat_message on public.chat_messages;
create trigger live_chat_message after insert or update on public.chat_messages for each row execute function public.live_on_chat_message();

-- Jemand ist raus (gegangen, rausgeworfen, Konto gelöscht, Chat beendet): Bescheid geben, Ersteller nachrücken lassen, leeren Chat löschen
create or replace function public.chat_on_member_gone() returns trigger
language plpgsql security definer set search_path = public as $$
declare nxt uuid;
begin
  perform live_send(old.user_id, 'chats', 'DELETE', jsonb_build_object('id', old.chat_id));
  select user_id into nxt from chat_members where chat_id = old.chat_id order by joined_at limit 1;
  if nxt is null then delete from chats where id = old.chat_id;
  else update chats set owner = nxt where id = old.chat_id and (owner is null or owner = old.user_id);
  end if;
  return null;
end $$;
drop trigger if exists chat_member_gone on public.chat_members;
create trigger chat_member_gone after delete on public.chat_members for each row execute function public.chat_on_member_gone();

-- ── Innenleben ──
-- Bin ich drin? Sperrt den Chat, damit Nachrichten der Reihe nach kommen. p_write = zählt als Nachricht (Tempo begrenzt)
create or replace function public.chat_gate(p_chat uuid, p_write boolean default false) returns public.chats
language plpgsql security definer set search_path = public as $$
declare c chats; me uuid := auth.uid();
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select * into c from chats where id = p_chat for update;
  if not found or not exists (select 1 from chat_members where chat_id = p_chat and user_id = me) then raise exception 'Diesen Chat gibt es nicht mehr'; end if;
  if p_write and (select count(*) from chat_messages where chat_id = p_chat and user_id = me and created_at > now() - interval '10 seconds') >= 10 then
    raise exception 'Langsam, langsam 😅 Gleich geht’s weiter';
  end if;
  return c;
end $$;

-- Wer ist mit @Name gemeint? Längere Namen zuerst, sonst träfe „@Timo“ auch Tim. „@alle“ = alle
create or replace function public.chat_mentions(p_chat uuid, p_text text) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare t text := lower(coalesce(p_text, '')); r record; k text; i int; res uuid[] := '{}';
begin
  if position('@' in t) = 0 then return res; end if;
  for r in select p.id, lower(p.display_name) n from chat_members m join profiles p on p.id = m.user_id
      where m.chat_id = p_chat and p.id is distinct from auth.uid() order by length(p.display_name) desc loop
    k := '@' || r.n; i := position(k in t);
    if t ~ '@alle([^[:alnum:]_]|$)' or (i > 0 and substr(t, i + length(k), 1) !~ '[[:alnum:]]') then res := res || r.id; end if;
    if i > 0 then t := replace(t, k, ' '); end if;
  end loop;
  return res;
end $$;

create or replace function public.chat_post(p_chat uuid, p_kind text, p_body text, p_data jsonb default '{}'::jsonb, p_reply bigint default null, p_nonce uuid default null)
returns public.chat_messages language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m chat_messages; q chat_messages; n text; d jsonb := p_data; u uuid; men uuid[] := '{}'; title text;
begin
  select display_name into n from profiles where id = me;
  if p_reply is not null then
    select * into q from chat_messages where id = p_reply and chat_id = p_chat and not gone and kind <> 'sys';
    -- Ausschnitt mitspeichern: dann muss das Handy die alte Nachricht nicht suchen
    if found then d := d || jsonb_build_object('re', jsonb_build_object('user', q.user_id, 'name', q.name, 'kind', q.kind, 'text', left(q.body, 120))); end if;
  end if;
  if p_kind in ('text', 'photo') then men := chat_mentions(p_chat, p_body); end if;
  insert into chat_messages(chat_id, user_id, name, kind, body, reply_to, data, mentions, nonce)
    values (p_chat, me, n, p_kind, p_body, q.id, d, men, p_nonce) returning * into m;
  update chat_members set read_id = m.id where chat_id = p_chat and user_id = me;
  if cardinality(men) > 0 then
    select '💬 ' || n || ' in „' || chat_title(p_chat) || '“' into title;
    foreach u in array men loop perform push_notify(u, 'chat-' || p_chat, title, left(coalesce(nullif(p_body, ''), '📷 Foto'), 140), '/chat/' || p_chat); end loop;
  end if;
  -- Nicht endlos: die letzten 500 Nachrichten und 100 Fotos
  if m.id % 10 = 0 then
    delete from chat_messages where chat_id = p_chat and id <= (select id from chat_messages where chat_id = p_chat order by id desc offset 500 limit 1);
    delete from chat_photos where chat_id = p_chat and msg_id <= (select msg_id from chat_photos where chat_id = p_chat order by msg_id desc offset 100 limit 1);
  end if;
  return m;
end $$;

create or replace function public.chat_title(p_chat uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select name from chats where id = p_chat),
    (select string_agg(n, ', ') from (select p.display_name n from chat_members m join profiles p on p.id = m.user_id where m.chat_id = p_chat order by m.joined_at limit 4) x))
$$;

-- Leute reinholen: nur eigene Kumpels
create or replace function public.chat_put_in(p_chat uuid, p_users uuid[]) returns uuid[]
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); u uuid; neu uuid[] := '{}';
begin
  for u in select distinct x from unnest(p_users) x where x is not null and x <> me loop
    if not exists (select 1 from friendships where a = least(me, u) and b = greatest(me, u) and accepted_at is not null) then raise exception 'Du kannst nur deine Kumpels reinholen'; end if;
    insert into chat_members(chat_id, user_id) values (p_chat, u) on conflict do nothing;
    if found then neu := neu || u; end if;
  end loop;
  if (select count(*) from chat_members where chat_id = p_chat) > 30 then raise exception 'Höchstens 30 Leute in einem Chat'; end if;
  return neu;
end $$;
create or replace function public.chat_names(p_users uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(p.display_name order by array_position(p_users, p.id)), '[]'::jsonb) from profiles p where p.id = any(p_users)
$$;
create or replace function public.chat_call_in(p_chat uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; n text;
begin
  select display_name into n from profiles where id = auth.uid();
  foreach u in array p_users loop
    perform push_notify(u, 'chat-' || p_chat, '💬 ' || n || ' hat dich in den Chat geholt', chat_title(p_chat), '/chat/' || p_chat);
  end loop;
end $$;

-- ── Für die App ──
create or replace function public.chat_clean_name(p_name text) returns text
language plpgsql immutable set search_path = public as $$
declare n text := regexp_replace(trim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', ' ', 'g')), '\s+', ' ', 'g');
begin
  if n = '' then return null; end if;
  if char_length(n) > 30 then raise exception 'Der Name darf höchstens 30 Zeichen haben'; end if;
  return n;
end $$;

create or replace function public.chat_start(p_users uuid[], p_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c uuid; neu uuid[];
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if (select count(*) from chats where owner = me) >= 10 then raise exception 'Du hast schon 10 Chats offen'; end if;
  insert into chats(name, owner) values (chat_clean_name(p_name), me) returning id into c;
  insert into chat_members(chat_id, user_id) values (c, me);
  neu := chat_put_in(c, p_users);
  if cardinality(neu) = 0 then raise exception 'Wähl mindestens einen Kumpel aus'; end if;
  perform chat_post(c, 'sys', null, jsonb_build_object('t', 'start', 'ids', to_jsonb(neu), 'names', chat_names(neu)));
  perform chat_call_in(c, neu);
  return c;
end $$;

create or replace function public.chat_add(p_chat uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare c chats := chat_gate(p_chat, true); neu uuid[];
begin
  if c.owner is distinct from auth.uid() and c.kicked && p_users then raise exception 'Wen der Ersteller rausgeworfen hat, kann nur er zurückholen'; end if;
  neu := chat_put_in(p_chat, p_users);
  if cardinality(neu) = 0 then return; end if;
  update chats set kicked = (select coalesce(array_agg(x), '{}') from unnest(kicked) x where x <> all(neu)) where id = p_chat;
  perform chat_post(p_chat, 'sys', null, jsonb_build_object('t', 'add', 'ids', to_jsonb(neu), 'names', chat_names(neu)));
  perform chat_call_in(p_chat, neu);
end $$;

create or replace function public.chat_rename(p_chat uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare c chats := chat_gate(p_chat, true); n text := chat_clean_name(p_name);
begin
  if n is not distinct from c.name then return; end if;
  update chats set name = n where id = p_chat;
  perform chat_post(p_chat, 'sys', null, jsonb_build_object('t', 'name', 'name', n));
end $$;

create or replace function public.chat_leave(p_chat uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chats := chat_gate(p_chat);
begin
  if (select count(*) from chat_members where chat_id = p_chat) > 1 then perform chat_post(p_chat, 'sys', null, '{"t":"leave"}'); end if;
  delete from chat_members where chat_id = p_chat and user_id = auth.uid(); -- Nachfolge und leeren Chat regelt der Trigger
end $$;

create or replace function public.chat_kick(p_chat uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chats := chat_gate(p_chat);
begin
  if c.owner is distinct from auth.uid() then raise exception 'Das kann nur der Ersteller'; end if;
  if p_user = auth.uid() or not exists (select 1 from chat_members where chat_id = p_chat and user_id = p_user) then return; end if;
  update chats set kicked = array_append(array_remove(kicked, p_user), p_user) where id = p_chat;
  delete from chat_members where chat_id = p_chat and user_id = p_user;
  perform chat_post(p_chat, 'sys', null, jsonb_build_object('t', 'kick', 'ids', jsonb_build_array(p_user), 'names', chat_names(array[p_user])));
  delete from push_queue where user_id = p_user and tag = 'chat-' || p_chat;
end $$;

create or replace function public.chat_end(p_chat uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chats := chat_gate(p_chat);
begin
  if c.owner is distinct from auth.uid() then raise exception 'Das kann nur der Ersteller'; end if;
  delete from chats where id = p_chat;
  delete from push_queue where tag = 'chat-' || p_chat;
end $$;

create or replace function public.chat_send(p_chat uuid, p_text text, p_reply bigint default null, p_nonce uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := trim(regexp_replace(coalesce(p_text, ''), '\n{3,}', E'\n\n', 'g'), E' \n\t\r'); m chat_messages;
begin
  select * into m from chat_messages where user_id = auth.uid() and nonce = p_nonce;
  if found then return to_jsonb(m); end if;
  perform chat_gate(p_chat, true);
  if t = '' then raise exception 'Die Nachricht ist leer'; end if;
  if char_length(t) > 1000 then raise exception 'Höchstens 1.000 Zeichen'; end if;
  return to_jsonb(chat_post(p_chat, 'text', t, '{}', p_reply, p_nonce));
end $$;

-- Foto: fertig verkleinertes JPEG von der App, p_thumb = winzige Vorschau, bis es geladen ist
create or replace function public.chat_photo(p_chat uuid, p_img text, p_thumb text, p_w int, p_h int, p_text text default null, p_reply bigint default null, p_nonce uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m chat_messages; t text := nullif(trim(coalesce(p_text, '')), ''); jpg text := '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$';
begin
  select * into m from chat_messages where user_id = auth.uid() and nonce = p_nonce;
  if found then return to_jsonb(m); end if;
  perform chat_gate(p_chat, true);
  if p_img is null or length(p_img) > 600000 or length(coalesce(p_thumb, '')) > 4000 then raise exception 'Das Bild ist zu groß'; end if;
  if p_img !~ jpg or (p_thumb is not null and p_thumb !~ jpg) or p_w not between 1 and 4000 or p_h not between 1 and 4000 then raise exception 'Das ist kein gültiges Bild'; end if;
  if char_length(t) > 1000 then raise exception 'Höchstens 1.000 Zeichen'; end if;
  if (select count(*) from chat_messages where user_id = auth.uid() and kind = 'photo' and created_at > now() - interval '1 minute') >= 10 then raise exception 'Kurze Pause, das waren viele Fotos'; end if;
  m := chat_post(p_chat, 'photo', t, jsonb_build_object('w', p_w, 'h', p_h, 'thumb', p_thumb), p_reply, p_nonce);
  insert into chat_photos(msg_id, chat_id, img) values (m.id, p_chat, p_img);
  return to_jsonb(m);
end $$;

-- Gleiches Emoji nochmal = zurücknehmen, anderes = tauschen
create or replace function public.chat_react(p_id bigint, p_emoji text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := auth.uid(); m chat_messages; r jsonb; had boolean;
begin
  select * into m from chat_messages where id = p_id;
  perform chat_gate(m.chat_id);
  select * into m from chat_messages where id = p_id for update;
  if m.gone or m.kind = 'sys' then return; end if;
  if p_emoji is null or char_length(p_emoji) not between 1 and 8 or p_emoji ~ '[[:alnum:][:space:][:cntrl:]<>&"''\\]' then raise exception 'Das geht nicht als Reaktion'; end if;
  had := coalesce(m.reactions->p_emoji ? me, false);
  select coalesce(jsonb_object_agg(k, v - me) filter (where jsonb_array_length(v - me) > 0), '{}'::jsonb) into r from jsonb_each(m.reactions) t(k, v);
  if not had then r := jsonb_set(r, array[p_emoji], coalesce(r->p_emoji, '[]'::jsonb) || to_jsonb(me)); end if;
  update chat_messages set reactions = r where id = p_id;
end $$;

create or replace function public.chat_delete(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare m chat_messages;
begin
  select * into m from chat_messages where id = p_id;
  perform chat_gate(m.chat_id);
  if m.user_id <> auth.uid() or m.kind = 'sys' then raise exception 'Du kannst nur deine eigenen Nachrichten löschen'; end if;
  update chat_messages set gone = true, body = null, data = '{}', reactions = '{}', mentions = '{}' where id = p_id and not gone;
  delete from chat_photos where msg_id = p_id;
  -- Auch aus den Antworten darauf verschwindet der Text
  update chat_messages set data = jsonb_set(data, '{re}', (data->'re') - 'text' || '{"gone":true}') where chat_id = m.chat_id and reply_to = p_id and data ? 're';
  delete from push_queue where tag = 'chat-' || m.chat_id and body = left(m.body, 140);
end $$;

create or replace function public.chat_read(p_chat uuid, p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); top bigint; u uuid;
begin
  select least(p_id, max(id)) into top from chat_messages where chat_id = p_chat;
  update chat_members set read_id = top where chat_id = p_chat and user_id = me and read_id < top;
  if not found then return; end if;
  delete from push_queue where user_id = me and tag = 'chat-' || p_chat and sent_at is null;
  for u in select user_id from chat_members where chat_id = p_chat loop
    perform live_send(u, 'chat_members', 'UPDATE', jsonb_build_object('chat_id', p_chat, 'user_id', me, 'read_id', top));
  end loop;
end $$;

-- Alles für Startseite und Zähler in einem Rutsch
create or replace function public.chat_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'owner', c.owner, 'kicked', to_jsonb(c.kicked),
      'members', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'online', is_online(p.id), 'read', m.read_id) order by m.joined_at)
                  from chat_members m join profiles p on p.id = m.user_id where m.chat_id = c.id),
      'last', to_jsonb(l),
      'unread', (select count(*) from chat_messages x where x.chat_id = c.id and x.id > me.read_id and x.user_id <> me.user_id and x.kind <> 'sys' and not x.gone),
      'pings', (select count(*) from chat_messages x where x.chat_id = c.id and x.id > me.read_id and me.user_id = any(x.mentions)))
    order by l.id desc nulls last), '[]'::jsonb)
  from chat_members me join chats c on c.id = me.chat_id
  left join lateral (select * from chat_messages x where x.chat_id = c.id order by x.id desc limit 1) l on true
  where me.user_id = auth.uid()
$$;

-- ── Spielkarte: „Wer macht mit?“ und wer dabei ist ──
create or replace function public.chat_card(p_kind text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g games; m matches;
begin
  if p_kind = 'game' then
    select * into g from games where id = p_id;
    if not found then return null; end if;
    return jsonb_build_object('src', 'game', 'id', g.id, 'game', case when g.rules->>'variant' = 'six' then 'kniffel6' else 'kniffel' end,
      'mode', g.mode, 'status', g.status, 'code', g.code, 'max', g.max_players, 'host', g.created_by, 'stake', 0,
      'players', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name) order by x.seat) from game_players x join profiles p on p.id = x.user_id where x.game_id = g.id),
      'winners', case when g.status = 'finished' and g.winner is not null then jsonb_build_array(g.winner) else '[]'::jsonb end);
  end if;
  select * into m from matches where id = p_id;
  if not found then return null; end if;
  return jsonb_build_object('src', 'match', 'id', m.id, 'game', m.game, 'multi', coalesce(m.settings->'multi', 'false'::jsonb),
    'mode', m.mode, 'status', m.status, 'code', m.code, 'max', m.max_players, 'host', m.created_by, 'stake', m.stake,
    'players', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name) order by x.seat) from match_players x join profiles p on p.id = x.user_id where x.match_id = m.id),
    'winners', case when m.status = 'finished' then coalesce(to_jsonb(m.winners), '[]'::jsonb) else '[]'::jsonb end);
end $$;
create or replace function public.chat_card_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end; k text; v uuid; d jsonb;
begin
  k := case when tg_table_name in ('games', 'game_players') then 'game' else 'match' end;
  v := coalesce(r->>'game_id', r->>'match_id', r->>'id');
  if not exists (select 1 from chat_messages where kind = 'game' and data->>'id' = v::text) then return null; end if;
  d := coalesce(chat_card(k, v), '{"status":"gone"}'::jsonb);
  update chat_messages set data = data || d where kind = 'game' and data->>'id' = v::text and data is distinct from data || d;
  return null;
exception when others then -- die Karte darf nie ein Spiel aufhalten
  raise warning 'Chat-Karte: %', sqlerrm;
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['games', 'matches'] loop
    execute format('drop trigger if exists chat_card_upd on public.%I', t);
    execute format('create trigger chat_card_upd after update of status on public.%I for each row when (old.status is distinct from new.status) execute function public.chat_card_touch()', t);
    execute format('drop trigger if exists chat_card_del on public.%I', t);
    execute format('create trigger chat_card_del after delete on public.%I for each row execute function public.chat_card_touch()', t);
  end loop;
  foreach t in array array['game_players', 'match_players'] loop
    execute format('drop trigger if exists chat_card_seat on public.%I', t);
    execute format('create trigger chat_card_seat after insert or delete on public.%I for each row execute function public.chat_card_touch()', t);
  end loop;
end $$;

create or replace function public.chat_game(p_chat uuid, p_kind text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb := chat_card(p_kind, p_id);
begin
  perform chat_gate(p_chat, true);
  if d is null or d->>'host' <> auth.uid()::text then raise exception 'Spiel nicht gefunden'; end if;
  if d->>'status' <> 'waiting' then raise exception 'Das Spiel läuft schon'; end if;
  if exists (select 1 from chat_messages where chat_id = p_chat and kind = 'game' and data->>'id' = p_id::text) then raise exception 'Das Spiel steht schon im Chat'; end if;
  return to_jsonb(chat_post(p_chat, 'game', null, d));
end $$;

-- Ergebnis teilen: nur echte, beendete Partien, in denen man selbst saß. Die Zahlen kommen vom Server
create or replace function public.chat_result(p_chat uuid, p_kind text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d jsonb := chat_card(p_kind, p_id); l jsonb; g games; m matches;
begin
  perform chat_gate(p_chat, true);
  if d is null or not exists (select 1 from jsonb_array_elements(d->'players') x where x->>'id' = me::text) then raise exception 'Spiel nicht gefunden'; end if;
  if d->>'status' <> 'finished' then raise exception 'Das Spiel läuft noch'; end if;
  if exists (select 1 from chat_messages where chat_id = p_chat and kind = 'result' and data->>'id' = p_id::text) then raise exception 'Das Ergebnis steht schon im Chat'; end if;
  if p_kind = 'game' then
    select * into g from games where id = p_id;
    select jsonb_agg(x order by (x->>'win')::boolean desc, (x->>'score')::int desc) into l from (
      select jsonb_build_object('id', p.id, 'name', p.display_name, 'score', gp.total, 'win', p.id is not distinct from g.winner, 'out', coalesce(gp.forfeited, false)) x
        from game_players gp join profiles p on p.id = gp.user_id where gp.game_id = p_id
      union all
      select jsonb_build_object('name', e->>'name', 'score', (e->>'total')::int, 'win', false, 'out', false) from jsonb_array_elements(coalesce(g.guests, '[]'::jsonb)) e) t;
  else
    select * into m from matches where id = p_id;
    select jsonb_agg(x order by (x->>'win')::boolean desc, (x->>'place')::int nulls last, (x->>'score')::int desc nulls last) into l from (
      select jsonb_build_object('id', p.id, 'name', p.display_name, 'win', p.id = any(coalesce(m.winners, '{}')), 'out', mp.forfeited,
        'score', case when m.game = 'poker' then case when m.settings->>'format' = 'cash' then (m.state#>>array['p', p.id::text, 'net'])::int end
                      when m.game = 'schocken' or (m.game = 'ships' and coalesce(m.settings->>'multi', 'false') <> 'true') then null else mp.score end,
        'place', case when m.game = 'poker' and m.settings->>'format' = 'tour' then (m.state#>>array['p', p.id::text, 'place'])::int end,
        'loser', m.game = 'schocken' and m.state->>'loser' = p.id::text) x
        from match_players mp join profiles p on p.id = mp.user_id where mp.match_id = p_id) t;
  end if;
  return to_jsonb(chat_post(p_chat, 'result', null, jsonb_build_object('id', p_id, 'game', d->'game', 'multi', d->'multi', 'list', l)));
end $$;

-- ── Aufräumen: eine Stunde niemand aus dem Chat online = weg, mit allen Nachrichten und Fotos ──
create or replace function public.chat_cleanup() returns int
language plpgsql security definer set search_path = public as $$
declare n int; alt timestamptz := now() - interval '1 hour';
begin
  delete from push_queue q using chats c where q.tag = 'chat-' || c.id and c.created_at < alt
    and not exists (select 1 from chat_members m join user_seen s on s.user_id = m.user_id where m.chat_id = c.id and s.seen_at >= alt);
  delete from chats c where c.created_at < alt
    and not exists (select 1 from chat_members m join user_seen s on s.user_id = m.user_id where m.chat_id = c.id and s.seen_at >= alt);
  get diagnostics n = row_count;
  return n;
end $$;
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    execute $c$select cron.schedule('chat-cleanup', '* * * * *', 'select public.chat_cleanup()')$c$;
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['live_on_chat_message()', 'chat_on_member_gone()', 'chat_gate(uuid,boolean)', 'chat_mentions(uuid,text)', 'chat_post(uuid,text,text,jsonb,bigint,uuid)', 'chat_title(uuid)',
    'chat_put_in(uuid,uuid[])', 'chat_names(uuid[])', 'chat_call_in(uuid,uuid[])', 'chat_clean_name(text)', 'chat_card(text,uuid)', 'chat_card_touch()', 'chat_cleanup()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['chat_start(uuid[],text)', 'chat_add(uuid,uuid[])', 'chat_rename(uuid,text)', 'chat_leave(uuid)', 'chat_kick(uuid,uuid)', 'chat_end(uuid)', 'chat_send(uuid,text,bigint,uuid)',
    'chat_photo(uuid,text,text,int,int,text,bigint,uuid)', 'chat_react(bigint,text)', 'chat_delete(bigint)', 'chat_read(uuid,bigint)', 'chat_list()', 'chat_game(uuid,text,uuid)', 'chat_result(uuid,text,uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Testaccounts: eigene Test-Chats mit wegräumen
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
  delete from chats c where exists (select 1 from chat_members x where x.chat_id = c.id and x.user_id = me)
    and not exists (select 1 from chat_members x where x.chat_id = c.id and not is_test_account(x.user_id));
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
