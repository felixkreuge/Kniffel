-- Fundament 2.0 für den Spielesaal:
-- Spiele-Registry (mit Not-Aus), Zug-Protokoll, Bot-Plätze, Statistik pro Spiel, Rangliste, Admin-Werkzeuge.
-- Die Zug-Funktionen der Spiele (0011–0014) schreiben über match_log() ins Protokoll.

-- ───────────── Registry ─────────────
create table if not exists public.match_games (
  id text primary key,
  name text not null,
  icon text not null default '🎮',
  min_players int not null default 2,
  max_players int not null default 6,
  has_bot boolean not null default false,
  has_local boolean not null default false,
  has_secret boolean not null default false,
  enabled boolean not null default true,
  added_at date not null default current_date
);
insert into public.match_games(id, name, icon, min_players, max_players, has_bot, has_local, has_secret, added_at) values
  ('ships', 'Schiffe versenken', '⚓', 2, 2, true, true, true, '2026-12-03'),
  ('schocken', 'Schocken', '🍺', 2, 6, true, true, false, '2026-12-03'),
  ('maumau', 'Mau-Mau', '🃏', 2, 6, true, true, true, '2026-12-03'),
  ('slf', 'Stadt-Land-Fluss', '✍️', 2, 6, true, true, true, '2026-12-03')
on conflict (id) do update set name = excluded.name, icon = excluded.icon, min_players = excluded.min_players,
  max_players = excluded.max_players, has_bot = excluded.has_bot, has_local = excluded.has_local, has_secret = excluded.has_secret;
alter table public.match_games enable row level security;
drop policy if exists match_games_read on public.match_games;
create policy match_games_read on public.match_games for select to anon, authenticated using (true);
revoke all on public.match_games from anon, authenticated;
grant select on public.match_games to anon, authenticated;

alter table public.matches drop constraint if exists matches_game_check;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'matches_game_fk') then
    alter table public.matches add constraint matches_game_fk foreign key (game) references public.match_games(id);
  end if;
end $$;
alter table public.matches add column if not exists vs_bot boolean not null default false;
alter table public.matches add column if not exists started_at timestamptz;
alter table public.match_players add column if not exists is_bot boolean not null default false;
alter table public.profiles add column if not exists is_bot boolean not null default false;
create index if not exists matches_game_status on public.matches(game, status);

create or replace function public.match_max(p_game text) returns int
language sql stable set search_path = public as $$
  select coalesce((select max_players from public.match_games where id = p_game), 2) $$;

-- ───────────── Zug-Protokoll ─────────────
-- Niemand liest direkt (Geheimes wie Starthände steht drin) – nur die Statistik-Funktionen.
create table if not exists public.match_moves (
  id bigserial primary key,
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  nr int not null,
  type text not null,
  data jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index if not exists match_moves_match on public.match_moves(match_id, nr);
create index if not exists match_moves_user on public.match_moves(user_id, type);
alter table public.match_moves enable row level security;
revoke all on public.match_moves from anon, authenticated;
revoke all on sequence public.match_moves_id_seq from anon, authenticated;

create or replace function public.match_log(p_id uuid, p_user uuid, p_type text, p_data jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into match_moves(match_id, user_id, nr, type, data)
    values (p_id, p_user, (select coalesce(max(nr), 0) + 1 from match_moves where match_id = p_id), p_type, coalesce(p_data, '{}'::jsonb));
end $$;

-- ───────────── Bots ─────────────
-- Bot-Konten ohne Passwort (Login unmöglich). Sie ziehen über match_bot_step, das kurz ihre Identität annimmt.
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000b001', 'kalle.bot@spieler.kniffel-berlin.de', '{"username":"kalle.bot"}'),
  ('00000000-0000-4000-8000-00000000b002', 'uschi.bot@spieler.kniffel-berlin.de', '{"username":"uschi.bot"}'),
  ('00000000-0000-4000-8000-00000000b003', 'atze.bot@spieler.kniffel-berlin.de', '{"username":"atze.bot"}'),
  ('00000000-0000-4000-8000-00000000b004', 'moni.bot@spieler.kniffel-berlin.de', '{"username":"moni.bot"}'),
  ('00000000-0000-4000-8000-00000000b005', 'dieter.bot@spieler.kniffel-berlin.de', '{"username":"dieter.bot"}')
on conflict (id) do nothing;
update public.profiles p set is_bot = true, display_name = x.n
  from (values ('00000000-0000-4000-8000-00000000b001'::uuid, 'Kalle 🤖'), ('00000000-0000-4000-8000-00000000b002'::uuid, 'Uschi 🤖'),
               ('00000000-0000-4000-8000-00000000b003'::uuid, 'Atze 🤖'), ('00000000-0000-4000-8000-00000000b004'::uuid, 'Moni 🤖'),
               ('00000000-0000-4000-8000-00000000b005'::uuid, 'Dieter 🤖')) x(id, n)
  where p.id = x.id;

-- Identität wechseln (nur intern) – gibt die vorherige zurück
create or replace function public.match_as(p_user text) returns text
language plpgsql security definer set search_path = public as $$
declare prev text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), true);
  return prev;
end $$;

-- Ein Bot-Zug. 'acted' = Bot hat gezogen, 'wait' = gleich nochmal fragen, 'idle' = kein Bot dran
create or replace function public.match_bot_step(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare m matches; acted boolean; caller text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  select * into m from matches where id = p_id for update;
  if not found or m.status <> 'playing' or not exists (select 1 from match_players where match_id = p_id and is_bot and not forfeited) then return 'idle'; end if;
  if auth.uid() is not null and not exists (select 1 from match_players where match_id = p_id and user_id = auth.uid()) then
    raise exception 'Nicht dein Spiel';
  end if;
  if m.updated_at > clock_timestamp() - interval '650 milliseconds' then return 'wait'; end if; -- Bots nicht hetzen
  begin
    execute format('select %I($1)', m.game || '_bot_move') into acted using p_id;
  exception when others then
    -- Bot hat sich verrannt: wie bei abgelaufener Zeit automatisch ziehen
    perform set_config('request.jwt.claim.sub', caller, true);
    raise warning 'Bot-Zug % fehlgeschlagen: %', m.game, sqlerrm;
    execute format('select %I($1)', m.game || '_timeout') using p_id;
    acted := true;
  end;
  perform set_config('request.jwt.claim.sub', caller, true);
  return case when acted then 'acted' else 'idle' end;
end $$;

-- ⚓ Bot: Treffer verfolgen (in Linie), sonst Schachbrett-Suche ohne Felder neben versenkten Schiffen
create or replace function public.ships_bot_cell(p_id uuid, p_bot uuid) returns int
language plpgsql security definer set search_path = public as $$
declare m matches; opp uuid; shots jsonb; shot int[]; hits int[]; sunkc int[] := '{}'; s text; open int[]; c int; touch boolean;
begin
  select * into m from matches where id = p_id;
  select user_id into opp from match_players where match_id = p_id and user_id <> p_bot;
  shots := coalesce(m.state->'shots'->(p_bot::text), '[]');
  select coalesce(array_agg((e->>0)::int), '{}') into shot from jsonb_array_elements(shots) e;
  select coalesce(array_agg((e->>0)::int), '{}') into hits from jsonb_array_elements(shots) e where e->>1 <> 'miss';
  for s in select jsonb_array_elements_text(coalesce(m.state->'sunk'->(opp::text), '[]')) loop
    sunkc := sunkc || ships_cells(jsonb_build_object('len', split_part(s, ':', 1)::int, 'x', split_part(s, ':', 2)::int,
      'y', split_part(s, ':', 3)::int, 'dir', split_part(s, ':', 4)));
  end loop;
  select coalesce(array_agg(h), '{}') into open from unnest(hits) h where not h = any(sunkc);
  touch := coalesce((m.settings->>'touch')::boolean, false);
  if array_length(open, 1) > 0 then
    select nb.n into c from (
      select o, n from unnest(open) o, lateral (select o - 10 n union all select o + 10 union all select o - 1 where o % 10 > 0
                                                union all select o + 1 where o % 10 < 9) t) nb
      where nb.n between 0 and 99 and not nb.n = any(shot)
      order by (nb.o - (nb.n - nb.o)) = any(open) desc, random() limit 1;
    if c is not null then return c; end if;
  end if;
  select x into c from generate_series(0, 99) x
    where not x = any(shot)
      and (touch or not exists (select 1 from unnest(sunkc) z where abs(z / 10 - x / 10) <= 1 and abs(z % 10 - x % 10) <= 1))
    order by case when random() < 0.8 then (x / 10 + x % 10) % 2 else 0 end, random() limit 1;
  if c is null then select x into c from generate_series(0, 99) x where not x = any(shot) order by random() limit 1; end if;
  return c;
end $$;

create or replace function public.ships_bot_move(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; b uuid;
begin
  select * into m from matches where id = p_id;
  if m.state->>'phase' = 'place' then
    select user_id into b from match_players where match_id = p_id and is_bot and not (m.state->'ready' ? user_id::text) limit 1;
    if b is null then return false; end if;
    perform match_as(b::text);
    perform ships_place(p_id, ships_random_fleet(coalesce((m.settings->>'touch')::boolean, false)));
    return true;
  elsif m.state->>'phase' = 'battle' and exists (select 1 from match_players where match_id = p_id and user_id = m.turn and is_bot) then
    b := m.turn;
    perform match_as(b::text);
    perform ships_shoot(p_id, ships_bot_cell(p_id, b));
    return true;
  end if;
  return false;
end $$;

-- 🍺 Bot: Einsen halten, zwei Sechsen drehen, stehen bei Schock/General/Straße oder wenn er vorne liegt
create or replace function public.schocken_bot_move(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; r jsonb; d int[]; lim int; sc int; best int; n int; ones int; sixes int;
begin
  select * into m from matches where id = p_id;
  if m.state->'round' is null or not exists (select 1 from match_players where match_id = p_id and user_id = m.turn and is_bot) then return false; end if;
  r := m.state->'round'; lim := coalesce((r->>'maxRolls')::int, 3); n := (r->>'rollNo')::int;
  perform match_as(m.turn::text);
  if n = 0 or (r->>'mustRoll')::boolean then perform schocken_roll(p_id, null); return true; end if;
  d := array[(r->'dice'->>0)::int, (r->'dice'->>1)::int, (r->'dice'->>2)::int];
  sc := (schocken_hand(d)->>'score')::int;
  select max((v->>'score')::int) into best from jsonb_each(r->'results') t(k, v);
  ones := (select count(*) from unnest(d) x where x = 1); sixes := (select count(*) from unnest(d) x where x = 6);
  if sc >= 6000 or n >= lim or (best is not null and sc > best and n >= 2) or (best is null and n >= 2 and sc >= 8000) then
    perform schocken_stand(p_id);
  elsif sixes >= 2 and ones = 0 and coalesce((m.settings->>'flip6')::boolean, true) then
    perform schocken_flip(p_id);
  elsif ones = 3 then
    perform schocken_stand(p_id);
  else
    perform schocken_roll(p_id, array[d[1] = 1, d[2] = 1, d[3] = 1]);
  end if;
  return true;
end $$;

-- 🃏 Bot: Buben aufheben, häufigste Farbe zuerst loswerden, Mau sagen
create or replace function public.maumau_bot_move(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; s jsonb; hand jsonb; pend int; top int; wish int; card int; pref int;
begin
  select * into m from matches where id = p_id;
  if m.state->>'phase' <> 'play' or not exists (select 1 from match_players where match_id = p_id and user_id = m.turn and is_bot) then return false; end if;
  s := m.settings; pend := (m.state->>'pending7')::int; top := (m.state->>'top')::int; wish := (m.state->>'wish')::int;
  select data->'hand' into hand from match_private where match_id = p_id and user_id = m.turn;
  select c into card from (select x::text::int c from jsonb_array_elements(hand) x) h
    where case when pend > 0 then c % 8 = 0 and coalesce((s->>'stack7')::boolean, true)
               when c % 8 = 4 and coalesce((s->>'jack')::boolean, true) then true
               when wish is not null then c / 8 = wish
               else c / 8 = top / 8 or c % 8 = top % 8 end
    order by (c % 8 = 4) asc, (select count(*) from jsonb_array_elements(hand) y where (y::text::int) / 8 = c / 8) desc, random()
    limit 1;
  perform match_as(m.turn::text);
  if card is not null then
    select (y::text::int) / 8 into pref from jsonb_array_elements(hand) y where (y::text::int) <> card group by 1 order by count(*) desc, random() limit 1;
    perform maumau_play(p_id, card, case when card % 8 = 4 and coalesce((s->>'jack')::boolean, true) then coalesce(pref, card / 8) end,
      jsonb_array_length(hand) = 2);
  elsif pend > 0 or not coalesce((m.state->>'drew')::boolean, false) then
    perform maumau_draw(p_id);
  else
    perform maumau_pass(p_id);
  end if;
  return true;
end $$;

-- ✍️ Bot: kleines Wörterbuch für die Standard-Kategorien, lässt ab und zu Lücken
create table if not exists public.slf_words (cat text not null, letter text not null, word text not null, primary key (cat, letter, word));
alter table public.slf_words enable row level security;
revoke all on public.slf_words from anon, authenticated;
insert into public.slf_words(cat, letter, word)
select c, upper(left(w, 1)), w from (values
  ('Stadt', 'Augsburg,Aachen,Berlin,Bremen,Cottbus,Chemnitz,Dresden,Dortmund,Essen,Erfurt,Frankfurt,Freiburg,Göttingen,Gera,Hamburg,Hannover,Ingolstadt,Innsbruck,Jena,Kiel,Köln,Leipzig,Lübeck,München,Mainz,Nürnberg,Neuss,Oldenburg,Osnabrück,Potsdam,Paris,Rostock,Regensburg,Stuttgart,Schwerin,Trier,Tübingen,Ulm,Usedom,Venedig,Verden,Wien,Weimar,Zürich,Zwickau'),
  ('Land', 'Australien,Albanien,Brasilien,Belgien,Chile,China,Dänemark,Deutschland,Estland,Ecuador,Frankreich,Finnland,Griechenland,Ghana,Holland,Honduras,Italien,Irland,Japan,Jemen,Kanada,Kenia,Lettland,Litauen,Mexiko,Marokko,Norwegen,Nepal,Oman,Peru,Polen,Rumänien,Russland,Spanien,Schweden,Türkei,Tunesien,Ungarn,Uganda,Vietnam,Venezuela,Wales,Zypern'),
  ('Fluss', 'Aller,Amazonas,Brahmaputra,Colorado,Donau,Dnjepr,Elbe,Ems,Fulda,Ganges,Havel,Isar,Inn,Jangtse,Jordan,Kongo,Lahn,Lech,Main,Mosel,Neckar,Nil,Oder,Ohio,Po,Rhein,Ruhr,Spree,Saale,Themse,Tiber,Ural,Unstrut,Vils,Weser,Werra,Zambezi'),
  ('Name', 'Anna,Ali,Bernd,Berta,Carla,Chris,Dieter,Doris,Emma,Erik,Felix,Frieda,Gabi,Günter,Hans,Heike,Ines,Ingo,Jonas,Julia,Kalle,Karin,Lena,Lutz,Max,Moni,Nina,Nils,Otto,Olga,Paul,Petra,Rita,Rolf,Sven,Sabine,Tom,Tanja,Uwe,Ulla,Vera,Volker,Willi,Wanda,Zoe,Zeno'),
  ('Tier', 'Affe,Ameise,Bär,Biber,Chamäleon,Dachs,Delfin,Elefant,Esel,Fuchs,Frosch,Giraffe,Gans,Hase,Hai,Igel,Iltis,Jaguar,Katze,Koala,Löwe,Luchs,Maus,Marder,Nashorn,Nilpferd,Otter,Ochse,Pinguin,Puma,Robbe,Rabe,Schwein,Spatz,Tiger,Taube,Uhu,Unke,Vogelspinne,Wolf,Wal,Zebra,Ziege'),
  ('Beruf', 'Arzt,Anwalt,Bäcker,Busfahrer,Chemiker,Clown,Dachdecker,Dolmetscher,Elektriker,Erzieher,Friseur,Fleischer,Gärtner,Glaser,Hausmeister,Hebamme,Informatiker,Imker,Journalist,Juwelier,Koch,Kellner,Lehrer,Lokführer,Maurer,Maler,Notar,Optiker,Polizist,Pilot,Richter,Reporter,Schreiner,Schaffner,Tischler,Tierarzt,Uhrmacher,Verkäufer,Winzer,Wirt,Zahnarzt,Zimmermann')
) v(c, ws), unnest(string_to_array(ws, ',')) w
on conflict do nothing;

create or replace function public.slf_bot_move(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; b uuid; ans jsonb := '{}'; v_cat text; w text;
begin
  select * into m from matches where id = p_id;
  if m.state->>'phase' = 'answer' then
    -- live: erst antworten, wenn jemand Stopp gerufen hat oder die Uhr fast abgelaufen ist
    if m.mode = 'live' and m.state->>'stopper' is null and m.deadline is not null and m.deadline - now() > interval '12 seconds' then return false; end if;
    select user_id into b from match_players where match_id = p_id and is_bot and not forfeited and not (coalesce(m.state->'done', '{}') ? user_id::text) limit 1;
    if b is null then return false; end if;
    for v_cat in select jsonb_array_elements_text(m.settings->'cats') loop
      w := null;
      if random() < 0.8 then select word into w from slf_words where slf_words.cat = v_cat and letter = m.state->>'letter' order by random() limit 1; end if;
      ans := ans || jsonb_build_object(v_cat, coalesce(w, ''));
    end loop;
    perform match_as(b::text);
    perform slf_save(p_id, ans, true);
    return true;
  elsif m.state->>'phase' = 'review' then
    select user_id into b from match_players where match_id = p_id and is_bot and not forfeited and not (coalesce(m.state->'ready', '{}') ? user_id::text) limit 1;
    if b is null then return false; end if;
    perform match_as(b::text);
    perform slf_ready(p_id);
    return true;
  end if;
  return false;
end $$;

-- ───────────── Admin ─────────────
create or replace function public.match_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false) $$;

create or replace function public.match_abort(p_id uuid, p_reason text default 'admin') returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id for update;
  if not found or m.status in ('finished', 'aborted') then return; end if;
  if m.pot > 0 then
    update profiles set coins = coins + m.stake where id in (select user_id from match_players where match_id = p_id and not is_bot);
    insert into coin_log(user_id, amount, reason, meta)
      select user_id, m.stake, 'refund', jsonb_build_object('match', p_id) from match_players where match_id = p_id and not is_bot;
  end if;
  update matches set status = 'aborted', pot = 0, turn = null, deadline = null, updated_at = now(), finished_at = now() where id = p_id;
  perform match_log(p_id, auth.uid(), 'abort', jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.match_admin_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not match_is_admin() then raise exception 'Nur für Admins'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'game', m.game, 'status', m.status, 'mode', m.mode, 'vsBot', m.vs_bot,
      'pot', m.pot, 'updated', m.updated_at, 'players', (select jsonb_agg(p.display_name order by mp.seat) from match_players mp join profiles p on p.id = mp.user_id where mp.match_id = m.id))
    order by m.updated_at desc), '[]'::jsonb)
    from matches m where m.status in ('waiting', 'playing'));
end $$;

create or replace function public.match_admin_abort(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not match_is_admin() then raise exception 'Nur für Admins'; end if;
  perform match_abort(p_id, 'admin');
end $$;

-- Not-Aus: Spiel aus dem Saal nehmen, laufende Partien mit Einsatz-Rückgabe abbrechen
create or replace function public.match_game_enable(p_game text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  if not match_is_admin() then raise exception 'Nur für Admins'; end if;
  update match_games set enabled = p_on where id = p_game;
  if not found then raise exception 'Unbekanntes Spiel'; end if;
  if not p_on then
    for x in select id from matches where game = p_game and status in ('waiting', 'playing') loop perform match_abort(x, 'disabled'); end loop;
  end if;
end $$;

-- ───────────── Statistik ─────────────
-- Spielspezifisch: { kpis: [{label, value, sub}], luck: {title, note, bars: [{label, actual, expected}]}, records: [{label, value}] }
create or replace function public.ships_stats(p_me uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select m.id, p_me = any(m.winners) won from matches m join match_players p on p.match_id = m.id and p.user_id = p_me
                where m.game = 'ships' and m.status = 'finished' and not p.forfeited),
  shots as (select mv.match_id, mv.data from match_moves mv join mine on mine.id = mv.match_id where mv.user_id = p_me and mv.type = 'shot'),
  opp as (select mv.data from match_moves mv join mine on mine.id = mv.match_id where mv.user_id <> p_me and mv.type = 'shot'),
  per as (select match_id, count(*) n from shots group by match_id)
  select jsonb_build_object(
    'kpis', jsonb_build_array(
      jsonb_build_object('label', 'Trefferquote', 'value', coalesce(round(100.0 * (select count(*) from shots where data->>'res' <> 'miss') / nullif((select count(*) from shots), 0)), 0) || ' %',
        'sub', (select count(*) from shots) || ' Schüsse'),
      jsonb_build_object('label', 'Versenkt', 'value', (select count(*) from shots where data->>'res' = 'sunk')::text, 'sub', 'Schiffe auf den Grund geschickt'),
      jsonb_build_object('label', 'Ø Schüsse pro Partie', 'value', coalesce(round((select avg(n) from per)), 0)::text, 'sub', 'eigene Schüsse'),
      jsonb_build_object('label', 'Verloren gegangen', 'value', (select count(*) from opp where data->>'res' = 'sunk')::text, 'sub', 'eigene Schiffe versenkt')),
    'luck', jsonb_build_object('title', 'Trefferglück', 'note', 'Zufällig geschossen trifft man 17 % der Felder',
      'bars', jsonb_build_array(
        jsonb_build_object('label', 'Du', 'actual', coalesce(round((select count(*) from shots where data->>'res' <> 'miss')::numeric / nullif((select count(*) from shots), 0), 3), 0), 'expected', 0.17),
        jsonb_build_object('label', 'Gegner', 'actual', coalesce(round((select count(*) from opp where data->>'res' <> 'miss')::numeric / nullif((select count(*) from opp), 0), 3), 0), 'expected', 0.17))),
    'records', jsonb_build_array(
      jsonb_build_object('label', 'Schnellster Sieg', 'value', coalesce((select min(n) || ' Schüsse' from per join mine on mine.id = per.match_id where mine.won), '–'))))
$$;

create or replace function public.schocken_stats(p_me uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select m.id from matches m join match_players p on p.match_id = m.id and p.user_id = p_me where m.game = 'schocken' and m.status = 'finished'),
  pub as (select p.public from match_players p join mine on mine.id = p.match_id where p.user_id = p_me),
  rolls as (select mv.data from match_moves mv join mine on mine.id = mv.match_id where mv.user_id = p_me and mv.type = 'roll'),
  faces as (select (r.data->'dice'->>(i - 1))::int f from rolls r, generate_series(1, 3) i
            where not coalesce((r.data->'held'->>(i - 1))::boolean, false) and (r.data->'dice'->>(i - 1))::int between 1 and 6),
  stands as (select mv.data from match_moves mv join mine on mine.id = mv.match_id where mv.user_id = p_me and mv.type = 'stand')
  select jsonb_build_object(
    'kpis', jsonb_build_array(
      jsonb_build_object('label', 'Schock aus', 'value', (select count(*) from stands where data->>'name' = 'Schock aus')::text, 'sub', '1-1-1 gewürfelt'),
      jsonb_build_object('label', 'Jule', 'value', (select count(*) from stands where data->>'name' = 'Jule')::text, 'sub', '4-2-1'),
      jsonb_build_object('label', 'Schock doof', 'value', (select count(*) from stands where data->>'name' = 'Schock doof')::text, 'sub', '1-1-2'),
      jsonb_build_object('label', 'Ø Würfe pro Zug', 'value', coalesce(round((select avg((data->>'rolls')::numeric) from stands), 1), 0)::text, 'sub', (select count(*) from stands) || ' Züge'),
      jsonb_build_object('label', 'Runden verloren', 'value', coalesce((select sum((public->>'lost')::int) from pub), 0)::text, 'sub', 'Deckel kassiert'),
      jsonb_build_object('label', 'Halbzeiten verloren', 'value', coalesce((select sum((public->>'halves')::int) from pub), 0)::text, 'sub', '🍺 ausgeben')),
    'luck', jsonb_build_object('title', 'Würfel-Check', 'note', 'Jede Augenzahl sollte 1/6 der Würfe sein',
      'bars', (select jsonb_agg(jsonb_build_object('label', f::text, 'actual', coalesce(round((select count(*) from faces where faces.f = g.f)::numeric / nullif((select count(*) from faces), 0), 3), 0), 'expected', 0.167) order by f)
               from generate_series(1, 6) g(f))),
    'records', jsonb_build_array(
      jsonb_build_object('label', 'Bester Wurf', 'value', coalesce((select data->>'name' from stands order by (data->>'score')::int desc limit 1), '–'))))
$$;

create or replace function public.maumau_stats(p_me uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select m.id from matches m join match_players p on p.match_id = m.id and p.user_id = p_me where m.game = 'maumau' and m.status = 'finished'),
  pub as (select p.match_id, p.public from match_players p join mine on mine.id = p.match_id where p.user_id = p_me),
  plays as (select mv.data from match_moves mv join mine on mine.id = mv.match_id where mv.user_id = p_me and mv.type = 'play'),
  deals as (select mv.data->'hands'->(p_me::text) h from match_moves mv join mine on mine.id = mv.match_id where mv.type = 'deal' and mv.data->'hands' ? p_me::text),
  rounds as (select count(*) n from match_moves mv join mine on mine.id = mv.match_id where mv.type = 'round')
  select jsonb_build_object(
    'kpis', jsonb_build_array(
      jsonb_build_object('label', 'Runden gewonnen', 'value', coalesce((select sum((public->>'rounds')::int) from pub), 0)::text, 'sub', 'von ' || (select n from rounds) || ' Runden'),
      jsonb_build_object('label', 'Ø gezogen pro Runde', 'value', coalesce(round((select sum((public->>'drawn')::int) from pub)::numeric / nullif((select n from rounds), 0), 1), 0)::text, 'sub', 'Karten vom Stapel'),
      jsonb_build_object('label', 'Buben gespielt', 'value', (select count(*) from plays where (data->>'card')::int % 8 = 4)::text, 'sub', 'Wünsch dir was'),
      jsonb_build_object('label', '7er verteilt', 'value', (select count(*) from plays where (data->>'card')::int % 8 = 0)::text, 'sub', 'Zieh zwei!'),
      jsonb_build_object('label', 'Mau vergessen', 'value', coalesce((select sum((public->>'maumiss')::int) from pub), 0)::text, 'sub', 'Strafkarten kassiert')),
    'luck', jsonb_build_object('title', 'Starthand-Check', 'note', 'Pro Starthand erwartet: 0,6 Buben, 0,6 Asse',
      'bars', jsonb_build_array(
        jsonb_build_object('label', 'Buben', 'actual', coalesce(round((select avg((select count(*) from jsonb_array_elements(h) c where (c::text::int) % 8 = 4)) from deals), 2), 0), 'expected', 0.625),
        jsonb_build_object('label', 'Asse', 'actual', coalesce(round((select avg((select count(*) from jsonb_array_elements(h) c where (c::text::int) % 8 = 7)) from deals), 2), 0), 'expected', 0.625),
        jsonb_build_object('label', '7er', 'actual', coalesce(round((select avg((select count(*) from jsonb_array_elements(h) c where (c::text::int) % 8 = 0)) from deals), 2), 0), 'expected', 0.625))),
    'records', jsonb_build_array(
      jsonb_build_object('label', 'Meiste Karten gezogen', 'value', coalesce((select max((public->>'drawn')::int) || ' in einer Partie' from pub), '–'))))
$$;

create or replace function public.slf_stats(p_me uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select m.id, m.state from matches m join match_players p on p.match_id = m.id and p.user_id = p_me where m.game = 'slf' and m.status = 'finished'),
  rounds as (select h, (select coalesce(sum(v::int), 0) from jsonb_each_text(h->'points'->(p_me::text)) t(k, v)) pts
             from mine, jsonb_array_elements(mine.state->'history') h where h->'points' ? p_me::text),
  pub as (select p.public from match_players p join mine on mine.id = p.match_id where p.user_id = p_me)
  select jsonb_build_object(
    'kpis', jsonb_build_array(
      jsonb_build_object('label', 'Ø Punkte pro Runde', 'value', coalesce(round((select avg(pts) from rounds)), 0)::text, 'sub', (select count(*) from rounds) || ' Runden'),
      jsonb_build_object('label', 'Exklusiv (20er)', 'value', coalesce((select sum((public->>'twenty')::int) from pub), 0)::text, 'sub', 'nur du hattest was'),
      jsonb_build_object('label', 'Stopp gerufen', 'value', (select count(*) from match_moves mv join mine on mine.id = mv.match_id where mv.user_id = p_me and mv.type = 'stop')::text, 'sub', 'als Erste:r fertig'),
      jsonb_build_object('label', '👎 kassiert', 'value', (select count(*) from rounds, jsonb_each(coalesce(h->'votes'->(p_me::text), '{}')) v where jsonb_array_length(v.value) > 0)::text, 'sub', 'angezweifelte Antworten'),
      jsonb_build_object('label', 'Lieblingsbuchstabe', 'value', coalesce((select h->>'letter' from rounds group by h->>'letter' order by avg(pts) desc limit 1), '–'), 'sub', 'beste Ø-Punkte')),
    'luck', jsonb_build_object('title', 'Buchstaben-Glück', 'note', 'C, I, J, O, U, V, Z sind fies – erwartet 30 % der Runden',
      'bars', jsonb_build_array(jsonb_build_object('label', 'Fiese Buchstaben',
        'actual', coalesce(round((select count(*) from rounds where h->>'letter' in ('C', 'I', 'J', 'O', 'U', 'V', 'Z'))::numeric / nullif((select count(*) from rounds), 0), 3), 0), 'expected', 0.304))),
    'records', jsonb_build_array(
      jsonb_build_object('label', 'Beste Runde', 'value', coalesce((select max(pts) || ' Punkte' from rounds), '–')),
      jsonb_build_object('label', 'Höchster Endstand', 'value', coalesce((select max((mine.state->'totals'->>(p_me::text))::int) || ' Punkte' from mine), '–'))))
$$;

-- Gemeinsame Kennzahlen eines Spiels für mich (Pass & Play zählt nicht – läuft nicht über den Server)
create or replace function public.match_stats(p_game text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); res jsonb; cur int := 0; best int := 0; s int := 0; r record; first boolean := true;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if not exists (select 1 from match_games where id = p_game) then raise exception 'Unbekanntes Spiel'; end if;
  create temp table if not exists t_ms (id uuid, at timestamptz, kind text, won boolean, draw boolean, forfeited boolean, opp_forfeit boolean,
    score int, dur numeric, stake int, share int, opps jsonb) on commit drop;
  truncate t_ms;
  insert into t_ms
  select m.id, m.finished_at, case when m.vs_bot then 'bot' else m.mode end,
    me = any(coalesce(m.winners, '{}')) and not p.forfeited,
    coalesce(array_length(m.winners, 1), 0) = 0,
    p.forfeited,
    exists (select 1 from match_players o where o.match_id = m.id and o.user_id <> me and o.forfeited),
    p.score, extract(epoch from (m.finished_at - coalesce(m.started_at, m.created_at))) / 60.0,
    m.stake, coalesce((p.reward->>'pot')::int, 0),
    (select jsonb_agg(jsonb_build_object('id', o.user_id, 'name', pr.display_name, 'bot', o.is_bot) order by o.seat)
       from match_players o join profiles pr on pr.id = o.user_id where o.match_id = m.id and o.user_id <> me)
  from matches m join match_players p on p.match_id = m.id and p.user_id = me
  where m.game = p_game and m.status = 'finished';

  -- Serien (neueste zuerst: aktuelle Serie, dann längste)
  for r in select won from t_ms order by at desc loop
    if r.won then s := s + 1; else s := 0; end if;
    if first and not r.won then first := false; end if;
    if first then cur := s; end if;
    best := greatest(best, s);
  end loop;

  select jsonb_build_object(
    'game', p_game,
    'played', count(*), 'wins', count(*) filter (where won), 'losses', count(*) filter (where not won and not draw), 'draws', count(*) filter (where draw),
    'byKind', jsonb_build_object(
      'live', jsonb_build_object('played', count(*) filter (where kind = 'live'), 'wins', count(*) filter (where kind = 'live' and won)),
      'async', jsonb_build_object('played', count(*) filter (where kind = 'async'), 'wins', count(*) filter (where kind = 'async' and won)),
      'bot', jsonb_build_object('played', count(*) filter (where kind = 'bot'), 'wins', count(*) filter (where kind = 'bot' and won))),
    'form', (select jsonb_build_object('played', count(*), 'wins', count(*) filter (where won)) from (select won from t_ms order by at desc limit 20) f),
    'streak', jsonb_build_object('current', cur, 'best', best),
    'avgMin', round(avg(dur)::numeric, 1),
    'avgMoves', (select round(avg(n), 1) from (select count(*) n from match_moves mv join t_ms on t_ms.id = mv.match_id where mv.user_id = me group by mv.match_id) x),
    'forfeits', jsonb_build_object('self', count(*) filter (where forfeited), 'opp', count(*) filter (where opp_forfeit)),
    'pot', coalesce(sum(share - stake) filter (where kind <> 'bot'), 0),
    'h2h', (select coalesce(jsonb_agg(x order by (x->>'played')::int desc), '[]') from (
              select jsonb_build_object('id', o->>'id', 'name', max(o->>'name'), 'bot', bool_or((o->>'bot')::boolean),
                'played', count(*), 'wins', count(*) filter (where t.won)) x
              from t_ms t, jsonb_array_elements(t.opps) o group by o->>'id') h),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'won', won, 'draw', draw, 'kind', kind, 'score', score,
                  'opps', (select jsonb_agg(o->>'name') from jsonb_array_elements(opps) o)) order by at desc), '[]')
                from (select * from t_ms order by at desc limit 40) l),
    'detail', case p_game when 'ships' then ships_stats(me) when 'schocken' then schocken_stats(me)
                          when 'maumau' then maumau_stats(me) when 'slf' then slf_stats(me) end)
  into res from t_ms;
  return res;
end $$;

-- Rangliste pro Spiel: ab 10 Partien gegen Menschen, nach Siegquote
create or replace function public.match_leaderboard(p_game text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'rate')::numeric desc, (x->>'played')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('id', p.user_id, 'name', pr.display_name, 'played', count(*), 'wins', count(*) filter (where p.user_id = any(coalesce(m.winners, '{}')) and not p.forfeited),
      'rate', round(count(*) filter (where p.user_id = any(coalesce(m.winners, '{}')) and not p.forfeited)::numeric / count(*), 3), 'me', p.user_id = auth.uid()) x
    from matches m join match_players p on p.match_id = m.id join profiles pr on pr.id = p.user_id
    where m.game = p_game and m.status = 'finished' and not m.vs_bot and not pr.is_bot
    group by p.user_id, pr.display_name having count(*) >= 10
    limit 50) t
$$;

-- Übersicht für den Spielesaal-Tab: Partien je Spiel
create or replace function public.match_overview() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(g.id, jsonb_build_object('played', coalesce(x.n, 0), 'wins', coalesce(x.w, 0))), '{}'::jsonb)
  from match_games g left join (
    select m.game, count(*) n, count(*) filter (where auth.uid() = any(coalesce(m.winners, '{}')) and not p.forfeited) w
    from matches m join match_players p on p.match_id = m.id and p.user_id = auth.uid() where m.status = 'finished' group by m.game) x on x.game = g.id
$$;

-- ───────────── Rechte ─────────────
do $$ declare f text; begin
  foreach f in array array['match_log(uuid,uuid,text,jsonb)','match_as(text)','ships_bot_cell(uuid,uuid)','ships_bot_move(uuid)',
    'schocken_bot_move(uuid)','maumau_bot_move(uuid)','slf_bot_move(uuid)','match_abort(uuid,text)',
    'ships_stats(uuid)','schocken_stats(uuid)','maumau_stats(uuid)','slf_stats(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['match_bot_step(uuid)','match_is_admin()','match_admin_list()','match_admin_abort(uuid)','match_game_enable(text,boolean)',
    'match_stats(text)','match_leaderboard(text)','match_overview()','match_max(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Bots nicht in Rangliste und Admin-Liste
create or replace function public.leaderboard() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'xp')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'name', p.display_name, 'xp', p.xp, 'level', level_for(p.xp), 'coins', p.coins,
      'cup', p.cup,
      'wins', (select count(*) from games g where g.winner = p.id and g.mode <> 'solo'),
      'games', (select count(*) from game_players gp join games g on g.id = gp.game_id where gp.user_id = p.id and g.status = 'finished')) x
    from profiles p where not p.is_bot order by p.xp desc limit 50
  ) t
$$;

create or replace function public.admin_players() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce((select is_admin from profiles where id = auth.uid()), false) then raise exception 'Nur für Admins'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'username', username, 'name', display_name,
    'coins', coins, 'xp', xp, 'level', level_for(xp), 'admin', is_admin) order by display_name), '[]'::jsonb) from profiles where not is_bot);
end $$;
