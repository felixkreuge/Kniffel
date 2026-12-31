-- ♠️ Poker (Texas Hold'em, 2–6 Leute) auf dem Spielesaal-Fundament. Plan und Regeln: docs/spiele/poker.md
-- Karten 0..51: Rang = c % 13 (0 = Ass, 1 = Zwei … 12 = König), Farbe = c / 13 (♠ ♥ ♦ ♣)
insert into public.match_games(id, name, icon, min_players, max_players, has_bot, has_local, has_secret, added_at) values
  ('poker', 'Poker', '♠️', 2, 6, true, false, true, '2026-12-31')
on conflict (id) do update set name = excluded.name, icon = excluded.icon, min_players = excluded.min_players,
  max_players = excluded.max_players, has_bot = excluded.has_bot, has_local = excluded.has_local, has_secret = excluded.has_secret;

-- ───────────── Blattwertung ─────────────
-- Höchste Karte einer Straße in einer Bitmaske (Bit = Wert 2..14, Bit 1 = Ass als Eins), 0 = keine
create or replace function public.poker_straight(p_mask int) returns int
language plpgsql immutable as $$
declare m int := p_mask | (case when p_mask & 16384 > 0 then 2 else 0 end); h int;
begin
  for h in reverse 14..5 loop
    if (m >> (h - 4)) & 31 = 31 then return h; end if;
  end loop;
  return 0;
end $$;

-- Bestes Blatt aus 5 bis 7 Karten als Zahl (höher = besser): Kategorie << 20, dann bis zu fünf Karten zu je 4 Bit.
-- 8 Straight Flush · 7 Vierling · 6 Full House · 5 Flush · 4 Straße · 3 Drilling · 2 Zwei Paare · 1 Paar · 0 Höchste Karte
create or replace function public.poker_score(p_cards int[]) returns int
language plpgsql immutable as $$
declare cnt int[] := '{0,0,0,0,0,0,0,0,0,0,0,0,0,0}'; sm int[] := '{0,0,0,0}'; sn int[] := '{0,0,0,0}'; mask int := 0;
  c int; v int; s int; h int; q int := 0; t int := 0; t2 int := 0; p1 int := 0; p2 int := 0; r int; n int; f int := 0;
begin
  foreach c in array p_cards loop
    v := case when c % 13 = 0 then 14 else c % 13 + 1 end; s := c / 13 + 1;
    cnt[v] := cnt[v] + 1; sm[s] := sm[s] | (1 << v); sn[s] := sn[s] + 1; mask := mask | (1 << v);
    if sn[s] >= 5 then f := s; end if;
  end loop;
  if f > 0 then
    h := poker_straight(sm[f]);
    if h > 0 then return (8 << 20) | (h << 16); end if;
  end if;
  for v in reverse 14..2 loop
    if cnt[v] = 4 then q := greatest(q, v);
    elsif cnt[v] = 3 then if t = 0 then t := v; elsif t2 = 0 then t2 := v; end if;
    elsif cnt[v] = 2 then if p1 = 0 then p1 := v; elsif p2 = 0 then p2 := v; end if;
    end if;
  end loop;
  if q > 0 then
    for v in reverse 14..2 loop if v <> q and cnt[v] > 0 then return (7 << 20) | (q << 16) | (v << 12); end if; end loop;
    return (7 << 20) | (q << 16);
  end if;
  if t > 0 and greatest(t2, p1) > 0 then return (6 << 20) | (t << 16) | (greatest(t2, p1) << 12); end if;
  if f > 0 then
    r := 5 << 20; n := 16;
    for v in reverse 14..2 loop if sm[f] & (1 << v) > 0 then r := r | (v << n); n := n - 4; exit when n < 0; end if; end loop;
    return r;
  end if;
  h := poker_straight(mask);
  if h > 0 then return (4 << 20) | (h << 16); end if;
  if t > 0 then r := (3 << 20) | (t << 16); n := 12;
  elsif p2 > 0 then r := (2 << 20) | (p1 << 16) | (p2 << 12); n := 8;
  elsif p1 > 0 then r := (1 << 20) | (p1 << 16); n := 12;
  else r := 0; n := 16; end if;
  s := case when t > 0 then 2 when p2 > 0 then 1 when p1 > 0 then 3 else 5 end; -- Beikarten
  for v in reverse 14..2 loop
    exit when s = 0;
    if cnt[v] > 0 and v <> t and v <> p1 and (v <> p2 or p2 = 0) then r := r | (v << n); n := n - 4; s := s - 1; end if;
  end loop;
  return r;
end $$;

create or replace function public.poker_cat(p_score int) returns text
language sql immutable as $$
  select case when p_score >> 16 = 142 then 'Royal Flush' else
    (array['Höchste Karte', 'Ein Paar', 'Zwei Paare', 'Drilling', 'Straße', 'Flush', 'Full House', 'Vierling', 'Straight Flush'])[(p_score >> 20) + 1] end $$;

-- ───────────── Kleine Helfer auf dem Spielstand ─────────────
-- state.order = alle Spieler in Sitzreihenfolge, state.p[<id>] = Platz: stack, bet (diese Straße), in (ganze Hand), dealt, folded, allin, acted, out, left …
create or replace function public.pk_n(s jsonb, u text, k text) returns int
language sql immutable as $$ select coalesce((s #>> array['p', u, k])::int, 0) $$;
create or replace function public.pk_b(s jsonb, u text, k text) returns boolean
language sql immutable as $$ select coalesce((s #>> array['p', u, k])::boolean, false) $$;
create or replace function public.pk_set(s jsonb, u text, p jsonb) returns jsonb
language sql immutable as $$ select jsonb_set(s, array['p', u], (s #> array['p', u]) || p) $$;
create or replace function public.pk_idx(s jsonb, u text) returns int
language sql immutable as $$ select (o - 1)::int from jsonb_array_elements_text(s->'order') with ordinality t(x, o) where x = u $$;

-- Nächster Platz im Uhrzeigersinn nach i. chips = hat Chips und sitzt am Tisch, act = kann noch handeln, in = noch in der Hand
create or replace function public.pk_after(s jsonb, i int, p_mode text) returns int
language plpgsql immutable set search_path = public as $$
declare n int := jsonb_array_length(s->'order'); k int; j int; u text;
begin
  for k in 1..n loop
    j := (i + k) % n; u := s->'order'->>j;
    if (case p_mode
      when 'chips' then pk_n(s, u, 'stack') > 0 and not pk_b(s, u, 'out') and not pk_b(s, u, 'left')
      when 'act' then pk_b(s, u, 'dealt') and not pk_b(s, u, 'folded') and not pk_b(s, u, 'allin')
      else pk_b(s, u, 'dealt') and not pk_b(s, u, 'folded') end) then return j; end if;
  end loop;
  return null;
end $$;
create or replace function public.pk_count(s jsonb, p_mode text) returns int
language sql immutable set search_path = public as $$
  select count(*)::int from jsonb_array_elements_text(s->'order') u where case p_mode
    when 'chips' then pk_n(s, u, 'stack') > 0 and not pk_b(s, u, 'out') and not pk_b(s, u, 'left')
    when 'act' then pk_b(s, u, 'dealt') and not pk_b(s, u, 'folded') and not pk_b(s, u, 'allin')
    else pk_b(s, u, 'dealt') and not pk_b(s, u, 'folded') end $$;

-- Chips in die Mitte (höchstens, was da ist)
create or replace function public.pk_pay(s jsonb, u text, p_amt int) returns jsonb
language plpgsql immutable set search_path = public as $$
declare st int := pk_n(s, u, 'stack'); a int := least(st, greatest(p_amt, 0));
begin
  return pk_set(s, u, jsonb_build_object('stack', st - a, 'bet', pk_n(s, u, 'bet') + a, 'in', pk_n(s, u, 'in') + a, 'allin', st - a = 0));
end $$;

create or replace function public.pk_int(v jsonb, p_def int, p_min int, p_max int) returns int
language plpgsql immutable as $$
begin
  if v is null or jsonb_typeof(v) <> 'number' then return p_def; end if;
  return greatest(p_min, least(p_max, round((v #>> '{}')::numeric)::bigint))::int;
exception when others then return p_def;
end $$;

-- Einstellungen säubern: Kaputtes wird ersetzt, nie abgelehnt (der Tisch ist beim Start vielleicht schon bezahlt)
create or replace function public.poker_settings(p jsonb, p_stake int, p_mode text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare cash boolean := p->>'format' = 'cash'; start int; lv int[] := '{}'; x jsonb; v int; prev int := 0;
begin
  start := case when cash and p_stake > 0 then p_stake else pk_int(p->'start', 1500, 20, 100000) end;
  if jsonb_typeof(p->'levels') = 'array' then
    for x in select * from jsonb_array_elements(p->'levels') limit 30 loop
      v := pk_int(x, greatest(prev, 1), 1, 1000000);
      v := greatest(v, prev); lv := lv || v; prev := v;
    end loop;
  end if;
  if coalesce(array_length(lv, 1), 0) = 0 or lv[1] * 2 > start then lv := array[greatest(1, start / 100)]; end if;
  return jsonb_build_object('format', case when cash then 'cash' else 'tour' end, 'start', start, 'levels', to_jsonb(lv),
    'every', case when array_length(lv, 1) = 1 then 0 else pk_int(p->'every', 8, 0, 60) end,
    'unit', case when p->>'unit' = 'min' and p_mode = 'live' then 'min' else 'hands' end,
    'ante', coalesce(p->>'ante', '') = 'true', 'secs', case when p_mode = 'live' then case when pk_int(p->'secs', 30, 0, 120) = 0 then 0 else pk_int(p->'secs', 30, 10, 120) end else 0 end,
    'rebuys', case when cash then 99 else pk_int(p->'rebuys', 0, 0, 99) end, 'rebuyLevels', pk_int(p->'rebuyLevels', 4, 1, 30),
    'payout', pk_int(p->'payout', 1, 1, 3), 'open', coalesce(p->>'open', 'true') <> 'false', 'limit', case when p->>'limit' = 'pl' then 'pl' else 'nl' end,
    'bots', pk_int(p->'bots', 0, 0, 5), 'botLevel', pk_int(p->'botLevel', 3, 1, 3), 'maxHands', case when cash then pk_int(p->'maxHands', 0, 0, 500) else 0 end);
end $$;

-- Einsatz einziehen: Bots zahlen nicht selbst, das regelt poker_init
create or replace function public.match_take_stake(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; bal int;
begin
  select * into m from matches where id = p_id;
  if m.stake > 0 and not exists (select 1 from profiles where id = p_user and is_bot) then
    select coins into bal from profiles where id = p_user for update;
    if bal < m.stake then raise exception 'Nicht genug Coins für den Einsatz (%)', m.stake; end if;
    update profiles set coins = coins - m.stake where id = p_user;
    update matches set pot = pot + m.stake where id = p_id;
  end if;
end $$;

-- Spiel anlegen: wie bisher, nur beim Poker darf auch gegen Bots ein Einsatz stehen
create or replace function public.match_create(p_game text, p_mode text default 'live', p_settings jsonb default '{}'::jsonb,
  p_opponents uuid[] default null, p_max int default null, p_stake int default 0)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_id uuid; n int := coalesce(array_length(p_opponents, 1), 0); o uuid; i int := 0; mx int; g record;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select * into g from match_games where id = p_game;
  if not found then raise exception 'Unbekanntes Spiel'; end if;
  if not g.enabled then raise exception 'Dieses Spiel ist gerade abgeschaltet'; end if;
  if p_mode not in ('live', 'async', 'bot') then raise exception 'Unbekannter Modus'; end if;
  -- Gegen Bots: sofort los, ohne Einsatz und ohne Coins
  if p_mode = 'bot' then
    if not g.has_bot then raise exception 'Für dieses Spiel gibt es noch keinen Bot'; end if;
    mx := greatest(2, least(g.max_players, coalesce(p_max, 2)));
    insert into matches(game, mode, vs_bot, settings, created_by, max_players, stake)
      values (p_game, 'live', true, coalesce(p_settings, '{}'::jsonb), me, mx, case when p_game = 'poker' then greatest(0, coalesce(p_stake, 0)) else 0 end) returning matches.id into v_id;
    insert into match_players(match_id, user_id, seat) values (v_id, me, 0);
    if p_game = 'poker' then perform match_take_stake(v_id, me); end if;
    insert into match_players(match_id, user_id, seat, is_bot)
      select v_id, b.id, row_number() over (order by b.id), true from (select id from profiles where is_bot order by id limit mx - 1) b;
    perform match_init(v_id);
    return v_id;
  end if;
  if p_stake is null or p_stake < 0 or p_stake > 10000 then raise exception 'Einsatz 0 bis 10.000'; end if;
  mx := least(match_max(p_game), coalesce(p_max, match_max(p_game)));
  if n + 1 > match_max(p_game) then raise exception 'Maximal % Spieler', match_max(p_game); end if;
  if n > 0 then
    if me = any(p_opponents) then raise exception 'Du kannst nicht gegen dich selbst spielen'; end if;
    if (select count(distinct x) from unnest(p_opponents) x) <> n then raise exception 'Spieler doppelt'; end if;
    if (select count(*) from profiles where profiles.id = any(p_opponents)) <> n then raise exception 'Spieler nicht gefunden'; end if;
    mx := n + 1;
  end if;
  if mx < 2 then raise exception 'Mindestens 2 Spieler'; end if;
  insert into matches(game, mode, settings, created_by, max_players, stake, code)
    values (p_game, p_mode, coalesce(p_settings, '{}'::jsonb), me, mx, p_stake, case when n = 0 then new_any_code() end)
    returning matches.id into v_id;
  insert into match_players(match_id, user_id, seat) values (v_id, me, 0);
  perform match_take_stake(v_id, me);
  if n > 0 then
    -- Herausgeforderte zahlen ihren Einsatz beim Start; reicht es nicht, gilt 0 für alle
    foreach o in array p_opponents loop
      i := i + 1;
      insert into match_players(match_id, user_id, seat) values (v_id, o, i);
      begin perform match_take_stake(v_id, o);
      exception when others then raise exception '% hat nicht genug Coins für den Einsatz', (select display_name from profiles where profiles.id = o);
      end;
    end loop;
    perform match_init(v_id);
  end if;
  return v_id;
end $$;

-- ───────────── Aufbau ─────────────
create or replace function public.poker_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; cfg jsonb; n int; have int; ord jsonb; ps jsonb;
begin
  select * into m from matches where id = p_id;
  cfg := poker_settings(m.settings, m.stake, m.mode);
  select count(*), count(*) filter (where is_bot) into n, have from match_players where match_id = p_id;
  if m.stake > 1000 then raise exception 'Beim Poker höchstens 1.000 Coins'; end if;
  -- Freie Plätze mit Bots auffüllen
  if (cfg->>'bots')::int > have and not (m.vs_bot and have > 0) then
    insert into match_players(match_id, user_id, seat, is_bot)
      select p_id, b.id, n + row_number() over () - 1, true from (select id from profiles where is_bot and id not in (select user_id from match_players where match_id = p_id)
        order by id limit least((cfg->>'bots')::int - have, 6 - n)) b;
    insert into match_private(match_id, user_id) select p_id, user_id from match_players where match_id = p_id on conflict do nothing;
  end if;
  select count(*), count(*) filter (where is_bot) into n, have from match_players where match_id = p_id;
  -- Um Coins: das Haus zahlt für die Bots ein, dafür spielen sie immer stark
  if m.stake > 0 and have > 0 then
    update matches set pot = pot + stake * have where id = p_id;
    cfg := cfg || '{"botLevel":3}';
  end if;
  -- Allein gegen Bots drängelt keine Uhr
  if n - have < 2 then cfg := cfg || '{"secs":0}'; end if;
  cfg := cfg || jsonb_build_object('bots', have);
  -- Plätze auslosen
  select jsonb_agg(user_id order by gen_random_uuid()) into ord from match_players where match_id = p_id;
  select jsonb_object_agg(user_id, jsonb_build_object('stack', (cfg->>'start')::int, 'buys', 1, 'bot', is_bot, 'time', 2, 'bet', 0, 'in', 0)) into ps
    from match_players where match_id = p_id;
  update matches set settings = cfg, vs_bot = have > 0, max_players = n, state = jsonb_build_object('phase', 'show', 'hand', 0, 'nr', 0, 'clock', 0, 'level', 0,
    'order', ord, 'p', ps, 'btn', null, 'sbi', null, 'bbi', null, 'board', '[]'::jsonb, 'log', '[]'::jsonb, 'dead', 0, 'progress', 0) where id = p_id;
  perform poker_deal(p_id);
end $$;

-- Neue Hand: Ausgeschiedene raus, Blinds, Button, mischen, geben
create or replace function public.poker_deal(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; s jsonb; cfg jsonb; u text; n int; alive int; r record; tour boolean; lv int; nl int; sb int; bb int; btn int; sbi int; bbi int;
  deck int[]; k int := 0; hands jsonb := '{}'; j int; cnt int; humans int; nx jsonb;
begin
  select * into m from matches where id = p_id for update;
  if not found or m.status <> 'playing' or m.state->>'phase' <> 'show' then return; end if;
  s := m.state; cfg := m.settings; tour := cfg->>'format' = 'tour'; n := jsonb_array_length(s->'order');
  alive := pk_count(s, 'chips');
  if tour then
    -- Mehrere auf einmal raus: wer mehr Chips in die Hand mitgebracht hat, liegt vorn
    cnt := alive + (select count(*) from jsonb_array_elements_text(s->'order') x where pk_n(s, x, 'stack') = 0 and not pk_b(s, x, 'out') and not pk_b(s, x, 'left'));
    for u in select x from jsonb_array_elements_text(s->'order') with ordinality t(x, o)
      where pk_n(s, x, 'stack') = 0 and not pk_b(s, x, 'out') and not pk_b(s, x, 'left') order by pk_n(s, x, 'start'), o desc loop
      s := pk_set(s, u, jsonb_build_object('out', true, 'place', cnt, 'dealt', false)); cnt := cnt - 1;
    end loop;
  end if;
  select count(*) into humans from jsonb_array_elements_text(s->'order') x
    where not pk_b(s, x, 'bot') and not pk_b(s, x, 'out') and not pk_b(s, x, 'left') and (tour or pk_n(s, x, 'stack') > 0);
  if alive < 2 or humans = 0 or (coalesce((cfg->>'maxHands')::int, 0) > 0 and (s->>'hand')::int >= (cfg->>'maxHands')::int) then
    perform poker_finish(p_id, s); return;
  end if;

  -- Blindstufe
  nl := jsonb_array_length(cfg->'levels');
  if s ? 'at' then s := s || jsonb_build_object('clock', (s->>'clock')::int + least(180, greatest(0, extract(epoch from now() - (s->>'at')::timestamptz)::int))); end if;
  lv := case when (cfg->>'every')::int = 0 then 0
    when cfg->>'unit' = 'min' then (s->>'clock')::int / ((cfg->>'every')::int * 60)
    else (s->>'hand')::int / (cfg->>'every')::int end;
  lv := least(lv, nl - 1);
  sb := (cfg->'levels'->>lv)::int; bb := sb * 2;
  nx := case when (cfg->>'every')::int > 0 and lv < nl - 1 then jsonb_build_object('sb', (cfg->'levels'->>(lv + 1))::int)
    || case when cfg->>'unit' = 'min' then jsonb_build_object('at', now() + make_interval(secs => (lv + 1) * (cfg->>'every')::int * 60 - (s->>'clock')::int))
       else jsonb_build_object('hands', (lv + 1) * (cfg->>'every')::int - (s->>'hand')::int) end end;

  -- Positionen: Big Blind einen weiter, Small Blind = letzter Big Blind, Button = letzter Small Blind (auch wenn der Platz leer ist)
  if s->>'bbi' is null then
    btn := floor(random() * n)::int; btn := pk_after(s, btn, 'chips');
    sbi := case when alive = 2 then btn else pk_after(s, btn, 'chips') end; bbi := pk_after(s, sbi, 'chips');
  else
    bbi := pk_after(s, (s->>'bbi')::int, 'chips');
    if alive = 2 then sbi := pk_after(s, bbi, 'chips'); btn := sbi;
    else
      sbi := (s->>'bbi')::int; btn := (s->>'sbi')::int;
      if btn in (sbi, bbi) then -- vorher zu zweit: Button auf den Platz vor dem Small Blind
        select t.x into btn from (select (sbi - d + n) % n x, d from generate_series(1, n - 1) d) t
          where t.x <> bbi and pk_n(s, s->'order'->>t.x, 'stack') > 0 and not pk_b(s, s->'order'->>t.x, 'out') and not pk_b(s, s->'order'->>t.x, 'left') order by t.d limit 1;
        btn := coalesce(btn, sbi);
      end if;
    end if;
  end if;

  for r in select x, not pk_b(s, x, 'out') and not pk_b(s, x, 'left') and pk_n(s, x, 'stack') > 0 as d from jsonb_array_elements_text(s->'order') x loop
    s := jsonb_set(s, array['p', r.x], ((s->'p'->r.x) - '{cards,last,vpip,ready,shown,ante}'::text[])
      || jsonb_build_object('bet', 0, 'in', 0, 'folded', false, 'allin', false, 'acted', false, 'dealt', r.d, 'start', pk_n(s, r.x, 'stack')));
  end loop;
  s := (s - '{result,aggr,last}'::text[]) || jsonb_build_object('phase', 'bet', 'hand', (s->>'hand')::int + 1, 'nr', (s->>'nr')::int + 1, 'street', 0, 'board', '[]'::jsonb,
    'btn', btn, 'sbi', sbi, 'bbi', bbi, 'level', lv, 'sb', sb, 'bb', bb, 'next', nx, 'cur', bb, 'min', bb, 'raises', 0, 'dead', 0, 'log', '[]'::jsonb, 'at', now());

  -- Mischen, reihum geben (ab links vom Button), vor Flop, Turn und River je eine Karte verbrennen
  select array_agg(c order by gen_random_uuid()) into deck from generate_series(0, 51) c;
  j := btn; cnt := alive;
  for k in 1..cnt loop
    j := pk_after(s, j, 'in'); u := s->'order'->>j;
    hands := hands || jsonb_build_object(u, jsonb_build_array(deck[k], deck[k + cnt]));
  end loop;
  k := 2 * cnt;
  update match_hidden set data = jsonb_build_object('board', to_jsonb(array[deck[k + 2], deck[k + 3], deck[k + 4], deck[k + 6], deck[k + 8]])) where match_id = p_id;
  update match_private p set data = case when hands ? p.user_id::text then jsonb_build_object('hand', hands->(p.user_id::text), 'nr', (s->>'hand')::int) else '{}'::jsonb end where p.match_id = p_id;

  -- Blinds, danach die Ante vom Big Blind (gehört allen, darum in „dead“)
  if pk_b(s, s->'order'->>sbi, 'dealt') then s := pk_pay(s, s->'order'->>sbi, sb); end if;
  u := s->'order'->>bbi;
  s := pk_pay(s, u, bb);
  if (cfg->>'ante')::boolean and pk_n(s, u, 'stack') > 0 then
    j := least(bb, pk_n(s, u, 'stack'));
    s := pk_set(s, u, jsonb_build_object('stack', pk_n(s, u, 'stack') - j, 'allin', pk_n(s, u, 'stack') = j, 'ante', j)) || jsonb_build_object('dead', j);
  end if;
  perform poker_advance(p_id, s, bbi);
end $$;

-- Wie geht es nach einer Aktion auf Platz i weiter: nächster Spieler, nächste Straße oder Ende der Hand
create or replace function public.poker_advance(p_id uuid, s jsonb, i int) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; u text; j int; k int; n int := jsonb_array_length(s->'order'); nxt int; act int; oth int; hid jsonb; st int; secs int; run int;
begin
  select * into m from matches where id = p_id;
  loop
    if pk_count(s, 'in') < 2 then perform poker_end(p_id, s, null); return; end if;
    act := pk_count(s, 'act');
    nxt := null; j := i;
    for k in 1..n loop
      j := pk_after(s, j, 'act'); exit when j is null;
      u := s->'order'->>j;
      if not pk_b(s, u, 'acted') or pk_n(s, u, 'bet') < (s->>'cur')::int then
        nxt := j;
        -- Der Letzte mit Chips muss nur noch handeln, wenn jemand mehr gesetzt hat als er
        if act = 1 then
          select coalesce(max(pk_n(s, x, 'bet')), 0) into oth from jsonb_array_elements_text(s->'order') x where x <> u and pk_b(s, x, 'dealt') and not pk_b(s, x, 'folded');
          if pk_n(s, u, 'bet') >= oth then nxt := null; end if;
        end if;
        exit;
      end if;
    end loop;
    if nxt is not null then
      u := s->'order'->>nxt;
      secs := (m.settings->>'secs')::int;
      update matches set state = s, turn = u::uuid, updated_at = now(),
        deadline = case when secs > 0 then now() + make_interval(secs => case when pk_b(s, u, 'away') then 4 else secs + 2 end) end where id = p_id;
      return;
    end if;
    -- Straße vorbei: Einsätze in die Mitte
    st := (s->>'street')::int;
    if act <= 1 and st < 3 then run := coalesce(run, st); end if;
    if st = 3 then perform poker_end(p_id, s, run); return; end if;
    select data into hid from match_hidden where match_id = p_id;
    st := st + 1;
    s := s || jsonb_build_object('street', st, 'cur', 0, 'min', (s->>'bb')::int, 'raises', 0, 'aggr', null,
      'board', (select jsonb_agg(x order by o) from jsonb_array_elements(hid->'board') with ordinality t(x, o) where o <= st + 2));
    for u in select jsonb_array_elements_text(s->'order') loop
      s := pk_set(s, u, jsonb_build_object('bet', 0, 'acted', false));
      if s->'p'->u->'last'->>0 not in ('fold', 'allin') then s := pk_set(s, u, '{"last":null}'); end if;
    end loop;
    i := (s->>'btn')::int;
  end loop;
end $$;

-- Eine Aktion ausführen (Regeln prüfen). p_auto = Zeit abgelaufen
create or replace function public.poker_do(p_id uuid, p_user uuid, p_type text, p_amount int default null, p_auto boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; s jsonb; u text := p_user::text; i int; bet int; st int; cur int; mn int; tot int; mx int; pot int; can boolean; full_raise boolean; kind text; x text;
begin
  select * into m from matches where id = p_id and game = 'poker' for update;
  if not found or m.status <> 'playing' or m.state->>'phase' <> 'bet' then raise exception 'Gerade ist keine Setzrunde'; end if;
  if m.turn is distinct from p_user then raise exception 'Du bist nicht dran'; end if;
  s := m.state; i := pk_idx(s, u); bet := pk_n(s, u, 'bet'); st := pk_n(s, u, 'stack'); cur := (s->>'cur')::int; mn := (s->>'min')::int;
  kind := p_type; mx := bet + st;
  can := (not pk_b(s, u, 'acted') or cur - bet >= mn) and pk_count(s, 'act') > 1;
  if m.settings->>'limit' = 'pl' then
    select coalesce(sum(pk_n(s, y, 'in')), 0) + (s->>'dead')::int into pot from jsonb_array_elements_text(s->'order') y;
    mx := least(mx, cur + pot + greatest(cur - bet, 0));
  end if;
  if kind = 'allin' then
    if bet + st <= cur or not can then kind := 'call'; else kind := 'raise'; p_amount := mx; end if;
  end if;
  if kind = 'call' and cur <= bet then kind := 'check'; end if;

  if kind = 'fold' then
    s := pk_set(s, u, '{"folded":true}');
  elsif kind = 'check' then
    if cur > bet then raise exception 'Checken geht nicht: mitgehen oder passen'; end if;
  elsif kind = 'call' then
    s := pk_pay(s, u, cur - bet);
  elsif kind = 'raise' then
    if not can then raise exception 'Erhöhen geht hier nicht mehr'; end if;
    tot := coalesce(p_amount, 0);
    if tot > bet + st then raise exception 'So viele Chips hast du nicht'; end if;
    if tot > mx then raise exception 'Pot-Limit: höchstens %', mx; end if;
    if tot <= cur or (tot < cur + mn and tot < bet + st) then raise exception 'Mindestens auf %', least(cur + mn, bet + st); end if;
    full_raise := tot - cur >= mn;
    s := pk_pay(s, u, tot - bet);
    if full_raise then
      s := s || jsonb_build_object('min', tot - cur);
      for x in select jsonb_array_elements_text(s->'order') loop if x <> u then s := pk_set(s, x, '{"acted":false}'); end if; end loop;
    end if;
    if cur = 0 then kind := 'bet'; end if;
    s := s || jsonb_build_object('cur', tot, 'raises', (s->>'raises')::int + 1, 'aggr', i);
  else raise exception 'Unbekannte Aktion';
  end if;

  tot := pk_n(s, u, 'bet');
  s := pk_set(s, u, jsonb_build_object('acted', true, 'last', jsonb_build_array(case when kind not in ('fold', 'check') and pk_n(s, u, 'stack') = 0 then 'allin' else kind end, tot))
    || case when (s->>'street')::int = 0 and kind in ('call', 'raise') then '{"vpip":true}'::jsonb else '{}'::jsonb end
    || case when p_auto then jsonb_build_object('miss', pk_n(s, u, 'miss') + 1, 'away', pk_n(s, u, 'miss') + 1 >= 2) else '{"miss":0,"away":false}'::jsonb end);
  s := s || jsonb_build_object('nr', (s->>'nr')::int + 1, 'progress', (s->>'progress')::int + 1,
    'last', jsonb_build_object('by', u, 'type', kind, 'to', tot, 'allin', pk_n(s, u, 'stack') = 0 and kind <> 'fold'),
    'log', (s->'log') || jsonb_build_array(jsonb_build_array(u, kind, tot, (s->>'street')::int)));
  perform poker_advance(p_id, s, i);
end $$;

-- Ende der Hand: Überzähliges zurück, Side-Pots, Gewinner, Karten zeigen. p_run = Straße, ab der das Board durchlief
create or replace function public.poker_end(p_id uuid, s jsonb, p_run int) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; board int[]; sc jsonb := '{}'; u text; x text; a int; b int; lvl int; prev int := 0; amt int; share int; rest int; best int; j int; k int; w text[]; el text[];
  pots jsonb := '[]'; won jsonb := '{}'; refund jsonb; showd boolean; res jsonb; all_open boolean; wait numeric; h jsonb; humans_broke boolean; net jsonb := '{}'; n int := jsonb_array_length(s->'order');
begin
  select * into m from matches where id = p_id;
  -- Was niemand mitgegangen ist, geht zurück
  select y, pk_n(s, y, 'in') into u, a from jsonb_array_elements_text(s->'order') y order by pk_n(s, y, 'in') desc limit 1;
  select coalesce(max(pk_n(s, y, 'in')), 0) into b from jsonb_array_elements_text(s->'order') y where y <> u;
  if a > b and not pk_b(s, u, 'left') then
    s := pk_set(s, u, jsonb_build_object('in', b, 'stack', pk_n(s, u, 'stack') + a - b, 'allin', false));
    refund := jsonb_build_object('id', u, 'amt', a - b);
  end if;
  select array_agg(e::int order by o) into board from jsonb_array_elements_text(s->'board') with ordinality t(e, o);
  showd := pk_count(s, 'in') > 1;
  if showd then
    for u in select y from jsonb_array_elements_text(s->'order') y where pk_b(s, y, 'dealt') and not pk_b(s, y, 'folded') loop
      select data->'hand' into h from match_private where match_id = p_id and user_id = u::uuid;
      sc := sc || jsonb_build_object(u, poker_score(board || (h->>0)::int || (h->>1)::int));
    end loop;
  end if;
  -- Töpfe: je Einsatzhöhe der Verbliebenen einer
  for lvl in select distinct pk_n(s, y, 'in') from jsonb_array_elements_text(s->'order') y where pk_b(s, y, 'dealt') and not pk_b(s, y, 'folded') order by 1 loop
    select coalesce(sum(greatest(least(pk_n(s, y, 'in'), lvl) - prev, 0)), 0) into amt from jsonb_array_elements_text(s->'order') y;
    select array_agg(y order by o) into el from jsonb_array_elements_text(s->'order') with ordinality t(y, o) where pk_b(s, y, 'dealt') and not pk_b(s, y, 'folded') and pk_n(s, y, 'in') >= lvl;
    if jsonb_array_length(pots) = 0 then amt := amt + (s->>'dead')::int; end if;
    pots := pots || jsonb_build_array(jsonb_build_object('amt', amt, 'el', to_jsonb(el)));
    prev := lvl;
  end loop;
  -- Mehr als der Höchste der Verbliebenen (jemand ist mitten in der Hand gegangen): in den letzten Topf
  select coalesce(sum(greatest(pk_n(s, y, 'in') - prev, 0)), 0) into rest from jsonb_array_elements_text(s->'order') y;
  k := jsonb_array_length(pots) - 1;
  if rest > 0 then pots := jsonb_set(pots, array[k::text, 'amt'], to_jsonb((pots->k->>'amt')::int + rest)); end if;
  for k in 0..jsonb_array_length(pots) - 1 loop
    select array_agg(e) into el from jsonb_array_elements_text(pots->k->'el') e;
    if showd then
      select max((sc->>e)::int) into best from unnest(el) e;
      select array_agg(e) into w from unnest(el) e where (sc->>e)::int = best;
    else w := el; end if;
    amt := (pots->k->>'amt')::int; share := amt / array_length(w, 1); rest := amt - share * array_length(w, 1);
    -- reihum ab links vom Button: dort landen auch die überzähligen Chips
    j := (s->>'btn')::int;
    for a in 1..n loop
      j := (j + 1) % n; x := s->'order'->>j;
      if x = any(w) then
        b := share + case when rest > 0 then 1 else 0 end; rest := greatest(rest - 1, 0);
        won := won || jsonb_build_object(x, coalesce((won->>x)::int, 0) + b);
        s := pk_set(s, x, jsonb_build_object('stack', pk_n(s, x, 'stack') + b));
      end if;
    end loop;
    pots := jsonb_set(pots, array[k::text], jsonb_build_object('amt', amt, 'w', to_jsonb(w), 'el', to_jsonb(el)));
  end loop;
  -- Wer zeigt: bei All-in und „alle zeigen“ jeder, sonst reihum ab dem letzten Angreifer nur, wer gewinnt oder besser ist als alles bisher Gezeigte
  if showd then
    all_open := p_run is not null or (m.settings->>'open')::boolean or exists (select 1 from jsonb_array_elements_text(s->'order') y where pk_b(s, y, 'allin') and not pk_b(s, y, 'folded'));
    j := coalesce((s->>'aggr')::int, (s->>'btn')::int + 1) + n - 1; best := -1;
    for a in 1..n loop
      j := (j + 1) % n; x := s->'order'->>j;
      if sc ? x then
        if all_open or (sc->>x)::int >= best or won ? x then
          select data->'hand' into h from match_private where match_id = p_id and user_id = x::uuid;
          s := pk_set(s, x, jsonb_build_object('cards', h));
          best := greatest(best, (sc->>x)::int);
        else sc := sc - x; end if;
      end if;
    end loop;
  end if;
  for x in select jsonb_array_elements_text(s->'order') loop
    if pk_b(s, x, 'dealt') then net := net || jsonb_build_object(x, pk_n(s, x, 'stack') - pk_n(s, x, 'start')); end if;
  end loop;
  -- Nur Töpfe mit Chips zeigen
  select coalesce(jsonb_agg(e order by o), '[]') into pots from jsonb_array_elements(pots) with ordinality t(e, o) where (e->>'amt')::int > 0;
  res := jsonb_build_object('pots', pots, 'won', won, 'score', sc, 'showdown', showd, 'run', p_run, 'net', net) || case when refund is null then '{}'::jsonb else jsonb_build_object('refund', refund) end;
  perform match_log(p_id, null, 'hand', jsonb_build_object('n', (s->>'hand')::int, 'board', s->'board', 'showdown', showd, 'won', won, 'net', net, 'bb', (s->>'bb')::int,
    'hands', (select jsonb_object_agg(user_id, data->'hand') from match_private where match_id = p_id and data ? 'hand'),
    'fold', (select coalesce(jsonb_agg(y), '[]') from jsonb_array_elements_text(s->'order') y where pk_b(s, y, 'folded')),
    'vpip', (select coalesce(jsonb_agg(y), '[]') from jsonb_array_elements_text(s->'order') y where pk_b(s, y, 'vpip')), 'log', s->'log'));
  -- Zeit zum Gucken; wer pleite ist und nachkaufen darf, bekommt mehr davon
  select bool_or(pk_n(s, y, 'stack') = 0 and pk_b(s, y, 'dealt') and not pk_b(s, y, 'bot') and poker_can_rebuy(m.settings, s, y)) into humans_broke from jsonb_array_elements_text(s->'order') y;
  wait := case when showd then 9 else 4.5 end + case when p_run is null then 0 else 1.6 * (3 - p_run) + 1 end + case when humans_broke then 15 else 0 end;
  s := s || jsonb_build_object('phase', 'show', 'nr', (s->>'nr')::int + 1, 'result', res, 'prev', jsonb_build_object('hand', (s->>'hand')::int, 'board', s->'board', 'result', res, 'log', s->'log',
    'cards', (select coalesce(jsonb_object_agg(y, s->'p'->y->'cards'), '{}') from jsonb_array_elements_text(s->'order') y where s->'p'->y ? 'cards')));
  update matches set state = s, turn = null, deadline = now() + make_interval(secs => wait), updated_at = now() where id = p_id;
end $$;

-- ───────────── Nachkaufen, Weiter, Zeigen, Zeitbank ─────────────
create or replace function public.poker_can_rebuy(cfg jsonb, s jsonb, u text) returns boolean
language sql immutable set search_path = public as $$
  select not pk_b(s, u, 'left') and not pk_b(s, u, 'out') and case when cfg->>'format' = 'cash' then pk_n(s, u, 'stack') < (cfg->>'start')::int
    else pk_n(s, u, 'stack') = 0 and pk_n(s, u, 'buys') <= (cfg->>'rebuys')::int and (s->>'level')::int < (cfg->>'rebuyLevels')::int end $$;

create or replace function public.poker_seat(p_id uuid) returns matches
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id and game = 'poker' for update;
  if not found or auth.uid() is null or not exists (select 1 from match_players where match_id = p_id and user_id = auth.uid()) then raise exception 'Nicht dein Spiel'; end if;
  if m.status <> 'playing' then raise exception 'Das Spiel ist vorbei'; end if;
  return m;
end $$;

create or replace function public.poker_act(p_id uuid, p_type text, p_amount int default null, p_nr int default null) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := poker_seat(p_id);
begin
  if p_nr is not null and p_nr <> (m.state->>'nr')::int then return; end if; -- doppelt getippt oder schon überholt
  perform poker_do(p_id, auth.uid(), p_type, p_amount);
end $$;

-- „Weiter“: sobald alle Anwesenden getippt haben, geht es sofort los
create or replace function public.poker_next(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := poker_seat(p_id); s jsonb := m.state; u text := auth.uid()::text; x text; ok boolean := true;
begin
  if s->>'phase' <> 'show' then return; end if;
  s := pk_set(s, u, '{"ready":true,"away":false,"miss":0}');
  for x in select jsonb_array_elements_text(s->'order') loop
    if not pk_b(s, x, 'bot') and not pk_b(s, x, 'ready') and not pk_b(s, x, 'out') and not pk_b(s, x, 'left') and not pk_b(s, x, 'away') then ok := false; end if;
  end loop;
  update matches set state = s, updated_at = now() where id = p_id;
  if ok then perform poker_deal(p_id); end if;
end $$;

create or replace function public.poker_rebuy(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := poker_seat(p_id); s jsonb := m.state; me uuid := auth.uid(); u text := auth.uid()::text; cfg jsonb := m.settings; amt int; cost int; bal int;
begin
  -- im Cash Game darf, wer gerade nicht mitspielt, jederzeit nachkaufen
  if s->>'phase' <> 'show' and (cfg->>'format' <> 'cash' or pk_b(s, u, 'dealt')) then raise exception 'Nachkaufen geht nur zwischen zwei Händen'; end if;
  if not poker_can_rebuy(cfg, s, u) then raise exception 'Nachkaufen geht gerade nicht'; end if;
  amt := (cfg->>'start')::int - pk_n(s, u, 'stack');
  cost := case when m.stake = 0 then 0 when cfg->>'format' = 'cash' then amt else m.stake end;
  if cost > 0 then
    select coins into bal from profiles where id = me for update;
    if bal < cost then raise exception 'Nicht genug Coins (%)', cost; end if;
    update profiles set coins = coins - cost where id = me;
    update matches set pot = pot + cost where id = p_id;
  end if;
  s := pk_set(s, u, jsonb_build_object('stack', pk_n(s, u, 'stack') + amt, 'buys', pk_n(s, u, 'buys') + 1, 'more', pk_n(s, u, 'more') + amt, 'paid', pk_n(s, u, 'paid') + cost));
  update matches set state = s, updated_at = now() where id = p_id;
end $$;

-- Eigene Karten nach der Hand freiwillig zeigen
create or replace function public.poker_show(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := poker_seat(p_id); s jsonb := m.state; u text := auth.uid()::text; h jsonb;
begin
  if s->>'phase' <> 'show' or not pk_b(s, u, 'dealt') then return; end if;
  select data->'hand' into h from match_private where match_id = p_id and user_id = auth.uid();
  if h is null then return; end if;
  s := jsonb_set(pk_set(s, u, jsonb_build_object('cards', h, 'shown', true)), array['prev', 'cards', u], h);
  update matches set state = s, updated_at = now() where id = p_id;
end $$;

-- Zeitbank: zweimal pro Spiel 30 Sekunden mehr
create or replace function public.poker_time(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := poker_seat(p_id); u text := auth.uid()::text;
begin
  if m.turn is distinct from auth.uid() or m.deadline is null then return; end if;
  if pk_n(m.state, u, 'time') <= 0 then raise exception 'Deine Zeitbank ist leer'; end if;
  update matches set state = pk_set(m.state, u, jsonb_build_object('time', pk_n(m.state, u, 'time') - 1)), deadline = greatest(m.deadline, now()) + interval '30 seconds', updated_at = now() where id = p_id;
end $$;

create or replace function public.poker_back(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := poker_seat(p_id); u text := auth.uid()::text;
begin
  if not pk_b(m.state, u, 'away') then return; end if;
  update matches set state = pk_set(m.state, u, '{"away":false,"miss":0}'), updated_at = now(),
    deadline = case when m.turn = auth.uid() and m.deadline is not null then now() + make_interval(secs => (m.settings->>'secs')::int) else m.deadline end where id = p_id;
end $$;

-- Frist um: nächste Hand, Check oder Fold
create or replace function public.poker_timeout(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; u text;
begin
  select * into m from matches where id = p_id for update;
  if not found or m.status <> 'playing' or m.deadline is null or m.deadline > now() then return; end if;
  if m.state->>'phase' = 'show' then perform poker_deal(p_id); return; end if;
  u := m.turn::text;
  if u is null then return; end if;
  if pk_b(m.state, u, 'bot') then perform poker_bot_move(p_id); return; end if;
  perform poker_do(p_id, m.turn, case when (m.state->>'cur')::int > pk_n(m.state, u, 'bet') then 'fold' else 'check' end, null, true);
end $$;

-- ───────────── Aufstehen und Schluss ─────────────
create or replace function public.poker_pay_out(p_id uuid, p_user uuid, p_amount int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_amount <= 0 then return; end if;
  update matches set pot = pot - p_amount where id = p_id;
  if exists (select 1 from profiles where id = p_user and is_bot) then return; end if; -- Bot-Gewinne gehen zurück ans Haus
  update profiles set coins = coins + p_amount where id = p_user;
  insert into coin_log(user_id, amount, reason, meta) values (p_user, p_amount, 'pot', jsonb_build_object('match', p_id, 'game', 'poker'));
end $$;

create or replace function public.poker_leave(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; s jsonb; u text := p_user::text; st int; seated int; humans int; was_in boolean; i int; tour boolean;
begin
  select * into m from matches where id = p_id for update;
  s := m.state; tour := m.settings->>'format' = 'tour'; i := pk_idx(s, u);
  if pk_b(s, u, 'left') then return; end if;
  if pk_b(s, u, 'out') then s := pk_set(s, u, '{"left":true}'); update matches set state = s, updated_at = now() where id = p_id; return; end if;
  was_in := s->>'phase' = 'bet' and pk_b(s, u, 'dealt') and not pk_b(s, u, 'folded');
  st := pk_n(s, u, 'stack');
  select count(*) into seated from jsonb_array_elements_text(s->'order') x where not pk_b(s, x, 'out') and not pk_b(s, x, 'left');
  s := pk_set(s, u, jsonb_build_object('left', true, 'stack', 0, 'folded', true, 'cash', st, 'last', jsonb_build_array('left', 0))
    || case when tour then jsonb_build_object('place', seated) else '{}'::jsonb end) || jsonb_build_object('nr', (s->>'nr')::int + 1);
  if not tour and m.stake > 0 then perform poker_pay_out(p_id, p_user, st); end if;
  select count(*), count(*) filter (where not pk_b(s, x, 'bot')) into seated, humans from jsonb_array_elements_text(s->'order') x where not pk_b(s, x, 'out') and not pk_b(s, x, 'left');
  if seated < 2 or humans = 0 then perform poker_finish(p_id, s);
  elsif was_in and (m.turn = p_user or pk_count(s, 'in') < 2) then perform poker_advance(p_id, s, i);
  else update matches set state = s, updated_at = now() where id = p_id; end if;
end $$;
create or replace function public.poker_on_leave(p_id uuid, p_user uuid) returns void
language sql security definer set search_path = public as $$ select poker_leave(p_id, p_user) $$;

-- Schluss: Plätze, Auszahlung, Belohnung
create or replace function public.poker_finish(p_id uuid, s jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; cfg jsonb; tour boolean; r record; k int; w uuid[]; pot int; pay int; pct int[]; n int; mid int; u text; top int; pays jsonb := '{}'; paid boolean;
begin
  select * into m from matches where id = p_id for update;
  cfg := m.settings; tour := cfg->>'format' = 'tour'; n := jsonb_array_length(s->'order');
  -- Mitten in der Hand (Letzter am Tisch): die Mitte gehört dem, der noch sitzt
  if s->>'phase' = 'bet' then
    select coalesce(sum(pk_n(s, x, 'in')), 0) + (s->>'dead')::int into mid from jsonb_array_elements_text(s->'order') x;
    select x into u from jsonb_array_elements_text(s->'order') x where not pk_b(s, x, 'out') and not pk_b(s, x, 'left') order by pk_b(s, x, 'folded'), pk_n(s, x, 'stack') desc limit 1;
    if u is not null then s := pk_set(s, u, jsonb_build_object('stack', pk_n(s, u, 'stack') + mid)); end if;
  end if;
  if tour then
    k := 0;
    for r in select x from jsonb_array_elements_text(s->'order') with ordinality t(x, o) where not pk_b(s, x, 'out') and not pk_b(s, x, 'left') order by pk_n(s, x, 'stack') desc, o loop
      k := k + 1; s := pk_set(s, r.x, jsonb_build_object('place', k));
    end loop;
    select array_agg(x::uuid) into w from jsonb_array_elements_text(s->'order') x where pk_n(s, x, 'place') = 1;
    pct := case least((cfg->>'payout')::int, case when n >= 4 then 3 when n = 3 then 2 else 1 end) when 1 then '{100}'::int[] when 2 then '{70,30}'::int[] else '{50,30,20}'::int[] end;
    pot := m.pot; pay := pot;
    if pot > 0 then
      for k in reverse array_length(pct, 1)..1 loop
        select x into u from jsonb_array_elements_text(s->'order') x where pk_n(s, x, 'place') = k;
        top := case when k = 1 then pay else pot * pct[k] / 100 end; pay := pay - top;
        perform poker_pay_out(p_id, u::uuid, top); pays := pays || jsonb_build_object(u, top);
        s := pk_set(s, u, jsonb_build_object('prize', top));
      end loop;
    end if;
  else
    for u in select x from jsonb_array_elements_text(s->'order') x where not pk_b(s, x, 'left') loop
      if m.stake > 0 then perform poker_pay_out(p_id, u::uuid, pk_n(s, u, 'stack')); end if;
      s := pk_set(s, u, jsonb_build_object('cash', pk_n(s, u, 'stack')));
    end loop;
    for u in select jsonb_array_elements_text(s->'order') loop
      s := pk_set(s, u, jsonb_build_object('net', pk_n(s, u, 'cash') - (cfg->>'start')::int - pk_n(s, u, 'more')));
      if m.stake > 0 then pays := pays || jsonb_build_object(u, pk_n(s, u, 'cash')); end if;
    end loop;
    select max(pk_n(s, x, 'net')) into top from jsonb_array_elements_text(s->'order') x;
    if top > 0 then select array_agg(x::uuid) into w from jsonb_array_elements_text(s->'order') x where pk_n(s, x, 'net') = top; end if;
  end if;
  update match_players p set score = case when tour then pk_n(s, p.user_id::text, 'stack') else pk_n(s, p.user_id::text, 'net') end where p.match_id = p_id;
  paid := (s->>'hand')::int - case when s->>'phase' = 'bet' then 1 else 0 end >= 5;
  update matches set state = (s || jsonb_build_object('phase', 'over')) where id = p_id;
  -- Unter 5 Händen gibt es weder Coins noch XP (kein Hinsetzen und gleich wieder Aufstehen)
  if not paid then update match_players set reward = '{"coins":0,"xp":0,"note":"zu kurz"}' where match_id = p_id and not is_bot; end if;
  perform match_finish(p_id, coalesce(w, '{}'), paid);
  -- Auszahlung und Netto in die Belohnung (für Ergebnis und Pott-Bilanz)
  for r in select * from match_players where match_id = p_id and not is_bot loop
    u := r.user_id::text;
    update match_players set reward = coalesce(reward, '{"coins":0,"xp":0}') || jsonb_build_object('pot', coalesce((pays->>u)::int, 0), 'net', coalesce((pays->>u)::int, 0) - m.stake - pk_n(s, u, 'paid'))
      || case when reward ? 'note' then '{"note":"weniger als 5 Hände gespielt"}'::jsonb else '{}'::jsonb end
      where match_id = p_id and user_id = r.user_id;
  end loop;
end $$;

-- Verlassen: Poker regelt Karten, Chips und Auszahlung selbst
create or replace function public.match_leave(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; left_ids uuid[];
begin
  select * into m from matches where id = p_id for update;
  if not found or not exists (select 1 from match_players where match_id = p_id and user_id = me) then raise exception 'Spiel nicht gefunden'; end if;
  if m.status in ('finished', 'aborted') then return; end if;
  if m.status = 'waiting' then
    if m.stake > 0 then update profiles set coins = coins + m.stake where id = me; update matches set pot = pot - m.stake where id = p_id; end if;
    if m.created_by = me then
      update profiles set coins = coins + m.stake where id in (select user_id from match_players where match_id = p_id and user_id <> me) and m.stake > 0;
      update matches set status = 'aborted', pot = 0, updated_at = now() where id = p_id;
    else
      delete from match_players where match_id = p_id and user_id = me;
      update matches set updated_at = now() where id = p_id;
    end if;
    return;
  end if;
  if m.game = 'poker' then
    -- Ausgeschieden oder aus dem Cash Game aufgestanden ist nicht aufgegeben
    update match_players set forfeited = true where match_id = p_id and user_id = me and m.settings->>'format' = 'tour'
      and not pk_b(m.state, me::text, 'out') and not pk_b(m.state, me::text, 'left');
    perform match_log(p_id, me, 'leave', jsonb_build_object('hand', (m.state->>'hand')::int));
    perform poker_leave(p_id, me);
    return;
  end if;
  update match_players set forfeited = true where match_id = p_id and user_id = me;
  perform match_log(p_id, me, 'leave', jsonb_build_object('progress', coalesce((m.state->>'progress')::int, 0)));
  select array_agg(user_id) into left_ids from match_players where match_id = p_id and not forfeited;
  -- gegen Bots: Mensch weg = Partie vorbei
  if m.vs_bot and not exists (select 1 from match_players where match_id = p_id and not forfeited and not is_bot) then
    perform match_finish(p_id, left_ids, false); return;
  end if;
  if coalesce(array_length(left_ids, 1), 0) <= 1 then
    perform match_finish(p_id, left_ids, coalesce((m.state->>'progress')::int, 0) >= 10);
  else
    execute format('select %I($1, $2)', m.game || '_on_leave') using p_id, me;
  end if;
end $$;

-- Abbruch (Admin/Not-Aus): beim Poker bekommt jeder zurück, was er eingezahlt hat bzw. im Cash Game seine Chips
create or replace function public.match_abort(p_id uuid, p_reason text default 'admin') returns void
language plpgsql security definer set search_path = public as $$
declare m matches; u text;
begin
  select * into m from matches where id = p_id for update;
  if not found or m.status in ('finished', 'aborted') then return; end if;
  if m.pot > 0 and m.game = 'poker' and m.status = 'playing' then
    for u in select user_id::text from match_players where match_id = p_id and not is_bot loop
      perform poker_pay_out(p_id, u::uuid, case when m.settings->>'format' = 'tour' then m.stake + pk_n(m.state, u, 'paid')
        else pk_n(m.state, u, 'stack') + case when m.state->>'phase' = 'bet' then pk_n(m.state, u, 'in') + pk_n(m.state, u, 'ante') else 0 end end);
    end loop;
  elsif m.pot > 0 then
    update profiles set coins = coins + m.stake where id in (select user_id from match_players where match_id = p_id and not is_bot);
    insert into coin_log(user_id, amount, reason, meta)
      select user_id, m.stake, 'refund', jsonb_build_object('match', p_id) from match_players where match_id = p_id and not is_bot;
  end if;
  update matches set status = 'aborted', pot = 0, turn = null, deadline = null, updated_at = now(), finished_at = now() where id = p_id;
  perform match_log(p_id, auth.uid(), 'abort', jsonb_build_object('reason', p_reason));
end $$;

-- ───────────── Bots ─────────────
-- Gewinnchance gegen p_opp unbekannte Hände (Zufallssimulation)
create or replace function public.poker_equity(p_hand int[], p_board int[], p_opp int, p_sims int) returns numeric
language plpgsql volatile set search_path = public as $$
declare rest int[]; n int; need int := 5 - coalesce(array_length(p_board, 1), 0); k int; j int; t int; i int; fb int[]; mine int; o int; best boolean; ties int; sum numeric := 0; draw int;
begin
  select array_agg(c) into rest from generate_series(0, 51) c where not c = any(p_hand || p_board);
  n := array_length(rest, 1); draw := need + 2 * p_opp;
  for i in 1..p_sims loop
    for k in 1..draw loop
      j := k + floor(random() * (n - k + 1))::int; t := rest[k]; rest[k] := rest[j]; rest[j] := t;
    end loop;
    fb := p_board || rest[1:need]; mine := poker_score(fb || p_hand); best := true; ties := 0;
    for k in 0..p_opp - 1 loop
      o := poker_score(fb || rest[need + 2 * k + 1:need + 2 * k + 2]);
      if o > mine then best := false; exit; elsif o = mine then ties := ties + 1; end if;
    end loop;
    if best then sum := sum + 1.0 / (ties + 1); end if;
  end loop;
  return sum / p_sims;
end $$;

-- Startkarten nach Chen: zu den besten wie viel Prozent gehören sie? (0,005 = Asse, 1 = 7-2)
create or replace function public.poker_top(a int, b int) returns numeric
language plpgsql immutable set search_path = public as $$
declare x int := (a % 13 + 12) % 13; y int := (b % 13 + 12) % 13; hi int := greatest(x, y); lo int := least(x, y); s numeric; g int := greatest(x, y) - least(x, y) - 1;
begin
  s := case hi when 12 then 10 when 11 then 8 when 10 then 7 when 9 then 6 else (hi + 2) / 2.0 end;
  if hi = lo then s := greatest(5, 2 * s);
  else
    s := s + case when a / 13 = b / 13 then 2 else 0 end - (array[0, 1, 2, 4, 5])[least(g, 4) + 1] + case when g <= 1 and hi < 10 then 1 else 0 end;
  end if;
  return case when s >= 20 then 0.005 when s > 14 then 0.009 else (array[1, .991, .964, .928, .882, .861, .789, .768, .671, .638, .517, .496, .433, .406, .255, .24, .178, .172, .107, .104,
    .066, .066, .044, .044, .024, .024, .021, .021, .014, .014, .014, .014])[(s + 1.5) * 2 + 1] end;
end $$;

-- Gewinnchance gegen Gegner, deren Karten zu dem passen, was sie bisher gemacht haben.
-- p_top: je Gegner der Anteil der Startkarten, die er so spielt. p_str: wie stark er nach dem Flop aufgetreten ist (1 = gar nicht)
create or replace function public.poker_equity_range(p_hand int[], p_board int[], p_top numeric[], p_str numeric[], p_sims int) returns numeric
language plpgsql volatile set search_path = public as $$
declare rest int[]; n int; have int := coalesce(array_length(p_board, 1), 0); need int; opp int := array_length(p_top, 1); pool int[] := '{}'; part int[]; a int; b int; i int; k int; t int; q int; tries int;
  used bigint; deadc bigint := 0; ok boolean; h int[]; fb int[]; mine int; o int; best boolean; ties int; sum numeric := 0; cnt int := 0; size constant int := 36;
begin
  need := 5 - have;
  select array_agg(c) into rest from generate_series(0, 51) c where not c = any(p_hand || p_board);
  n := array_length(rest, 1);
  -- Je Gegner ein Vorrat passender Hände, die stärksten zuerst
  for k in 1..opp loop
    part := '{}'; tries := 0;
    while coalesce(array_length(part, 1), 0) < size and tries < 900 loop
      tries := tries + 1; a := rest[1 + floor(random() * n)::int]; b := rest[1 + floor(random() * n)::int];
      if a <> b and (tries > 700 or poker_top(a, b) <= p_top[k]) then part := part || (a * 64 + b); end if;
    end loop;
    if have > 0 and p_str[k] > 1 then select array_agg(e order by poker_score(p_board || array[e / 64, e % 64]) desc) into part from unnest(part) e; end if;
    pool := pool || part;
  end loop;
  for i in 1..p_sims loop
    used := 0; h := '{}'; ok := true;
    for k in 0..opp - 1 loop
      for q in 1..4 loop
        t := pool[k * size + 1 + least(size - 1, floor(size * power(random(), p_str[k + 1]))::int)]; a := t / 64; b := t % 64;
        ok := (used & ((1::bigint << a) | (1::bigint << b))) = 0; exit when ok;
      end loop;
      exit when not ok;
      used := used | (1::bigint << a) | (1::bigint << b); h := h || a || b;
    end loop;
    continue when not ok;
    fb := p_board; k := 0;
    while k < need loop
      a := rest[1 + floor(random() * n)::int];
      if used & (1::bigint << a) = 0 then used := used | (1::bigint << a); fb := fb || a; k := k + 1; end if;
    end loop;
    mine := poker_score(fb || p_hand); best := true; ties := 0; cnt := cnt + 1;
    for k in 0..opp - 1 loop
      o := poker_score(fb || h[2 * k + 1:2 * k + 2]);
      if o > mine then best := false; exit; elsif o = mine then ties := ties + 1; end if;
    end loop;
    if best then sum := sum + 1.0 / (ties + 1); end if;
  end loop;
  return sum / greatest(cnt, 1);
end $$;

-- Der starke Bot: spielt nach Position, liest die Einsätze der anderen, rechnet Pot Odds, setzt für Wert und blufft in Maßen
create or replace function public.poker_pro(m matches, u text, h int[], bd int[], loose numeric, bluff numeric) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s jsonb := m.state; x text; bb numeric := (s->>'bb')::int; cur int := (s->>'cur')::int; street int := (s->>'street')::int; raises int := (s->>'raises')::int;
  bet int := pk_n(s, u, 'bet'); st int := pk_n(s, u, 'stack'); tocall int; pot int; odds numeric; top numeric := poker_top(h[1], h[2]); n int; behind int := 0; i int; j int; me int; len int; eff numeric; lim numeric; eq numeric;
  tops numeric[] := '{}'; strs numeric[] := '{}'; t numeric; v numeric; e jsonb; r numeric := random(); pre int; lead boolean; short boolean; opps text[]; limp int; z int;
begin
  tocall := least(greatest(cur - bet, 0), st); len := jsonb_array_length(s->'order'); me := pk_idx(s, u);
  select coalesce(sum(pk_n(s, y, 'in')), 0) + (s->>'dead')::int into pot from jsonb_array_elements_text(s->'order') y;
  odds := tocall::numeric / greatest(pot + tocall, 1);
  select array_agg(y) into opps from jsonb_array_elements_text(s->'order') y where y <> u and pk_b(s, y, 'dealt') and not pk_b(s, y, 'folded');
  n := array_length(opps, 1);
  -- wirksamer Stapel in Big Blinds
  select least(st + bet, max(pk_n(s, y, 'stack') + pk_n(s, y, 'bet'))) / bb into eff from unnest(opps) y;
  -- Was sagt das bisherige Spiel über jeden Gegner?
  foreach x in array opps loop
    t := case when x = s->'order'->>(s->>'bbi')::int then 0.9 else 0.75 end; v := 1; pre := 0;
    for e in select * from jsonb_array_elements(s->'log') loop
      if (e->>3)::int = 0 and e->>1 in ('raise', 'bet', 'allin') then pre := pre + 1; end if;
      continue when e->>0 <> x;
      if (e->>3)::int = 0 then
        if e->>1 in ('raise', 'bet', 'allin') then t := least(t, case when pre >= 3 then 0.05 when pre = 2 then 0.11 when len = 2 then 0.65 else 0.3 end);
          if (e->>2)::int > 12 * bb and pre < 3 then t := least(t, 0.12); end if;
        elsif e->>1 = 'call' then t := least(t, case when pre >= 2 then 0.13 when pre = 1 then case when len = 2 then 0.6 else 0.33 end else 0.55 end); end if;
      elsif e->>1 in ('raise', 'allin') then v := v + 2.2;
      elsif e->>1 = 'bet' then v := v + 0.9;
      elsif e->>1 = 'call' then v := v + 0.5; end if;
    end loop;
    if pk_b(s, x, 'allin') and pk_n(s, x, 'in') < 10 * bb then t := greatest(t, 0.35); end if;
    tops := tops || t; strs := strs || least(v, 5);
  end loop;

  if street = 0 then
    for i in 1..len - 1 loop -- wer nach mir noch dran ist
      x := s->'order'->>((me + i) % len);
      if pk_b(s, x, 'dealt') and not pk_b(s, x, 'folded') and not pk_b(s, x, 'allin') and not pk_b(s, x, 'acted') then behind := behind + 1; end if;
    end loop;
    if raises = 0 then
      select count(*) into limp from jsonb_array_elements(s->'log') l where l->>1 = 'call';
      if eff <= 11 then -- Push oder Fold
        lim := (array[0.62, 0.62, 0.4, 0.3, 0.23, 0.19])[least(behind, 5) + 1] * least(1.35, 10 / greatest(eff, 1)) - 0.05 * limp;
        if top <= lim then return '{"act":"allin"}'; end if;
        return jsonb_build_object('act', case when tocall = 0 then 'check' when odds < 0.12 then 'call' else 'fold' end);
      end if;
      lim := (array[0.45, 0.62, 0.45, 0.3, 0.22, 0.17])[least(behind, 5) + 1] * (1 + loose);
      if len = 2 then lim := 0.8; end if;
      if limp > 0 or tocall = 0 then lim := lim * 0.45; end if;
      if top <= lim then return jsonb_build_object('act', 'raise', 'tot', round(bb * (case when eff < 25 then 2.1 else 2.4 + random() * 0.4 end + limp))); end if;
      if tocall = 0 then return '{"act":"check"}'; end if;
      -- billig zuschauen
      if (limp > 0 and top <= 0.5) or (behind <= 1 and top <= 0.8) then return '{"act":"call"}'; end if;
      return '{"act":"fold"}';
    end if;
    eq := poker_equity_range(h, bd, tops, strs, 140);
    short := tocall >= st * 0.35 or eff <= 14;
    lim := case when raises >= 2 then 0.028 when len = 2 then 0.14 else 0.055 end * (1 + loose);
    if top <= lim then return jsonb_build_object('act', case when short then 'allin' else 'raise' end, 'tot', round(cur * (2.6 + random() * 0.6) + bb * (n - 1))); end if;
    if raises = 1 and not short and n = 1 and top between 0.18 and 0.42 and r < bluff * 0.8 then return jsonb_build_object('act', 'raise', 'tot', round(cur * 3)); end if;
    if short and eff <= 14 and raises = 1 and eq > 0.53 and n = 1 then return '{"act":"allin"}'; end if;
    -- Mitgehen: Chance besser als der Preis, mit Abschlag, wenn danach noch gesetzt wird
    t := case when tocall >= st then 0.015 when behind = 0 then 0.03 else 0.075 end;
    if eq > odds + t and (top <= case when raises >= 2 then 0.13 when len = 2 then 0.72 when behind = 0 and cur <= 3.5 * bb then 0.52 else 0.27 end * (1 + loose) or tocall >= st) then return '{"act":"call"}'; end if;
    return '{"act":"fold"}';
  end if;

  eq := poker_equity_range(h, bd, tops, strs, 220);
  select coalesce((select l->>0 = u from jsonb_array_elements(s->'log') with ordinality q(l, o) where l->>1 in ('raise', 'bet', 'allin') and (l->>3)::int < street order by o desc limit 1), false) into lead;
  if tocall = 0 then
    t := case n when 1 then 0.57 when 2 then 0.46 else 0.4 end;
    if eq > t and r < (case when eq > 0.9 and street < 3 then 0.65 else 0.9 end) then
      return jsonb_build_object('act', 'raise', 'tot', round(pot * (case when eq > 0.8 then 0.7 else 0.5 end + random() * 0.2))); end if;
    -- Bluff und Halbbluff: lieber allein gegen einen und wenn ich vorher Druck gemacht habe
    v := case when lead then 0.5 else 0.16 end * case when n = 1 then 1 when n = 2 then 0.4 else 0.1 end * case street when 1 then 1 when 2 then 0.7 else 0.55 end * (0.7 + 3 * bluff);
    if street < 3 and eq between 0.28 and 0.45 then v := v * 1.3; elsif street = 3 and eq > 0.3 then v := 0; end if;
    if r < v then return jsonb_build_object('act', 'raise', 'tot', round(pot * (0.45 + random() * 0.25))); end if;
    return '{"act":"check"}';
  end if;
  if raises < 4 and eq > (case when raises >= 2 then 0.8 when n = 1 then 0.7 else 0.62 end) and not (street < 3 and eq > 0.92 and r < 0.3) then
    return jsonb_build_object('act', 'raise', 'tot', round(cur + (pot + tocall) * (0.55 + random() * 0.35))); end if;
  if eq > odds + (case when tocall >= st or street = 3 then 0.01 else 0.03 end) then return '{"act":"call"}'; end if;
  if raises = 1 and n = 1 and street < 3 and eq > 0.25 and r < bluff * 0.8 then return jsonb_build_object('act', 'raise', 'tot', round(cur * 2.8)); end if;
  return '{"act":"fold"}';
end $$;

-- Ein Bot-Zug. Der Bot kennt nur seine eigenen Karten
create or replace function public.poker_bot_move(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; s jsonb; u text; lvl int; h int[]; bd int[]; n int; eq numeric; rel numeric; adj numeric; odds numeric; loose numeric; agg numeric; bluff numeric; tocall int; pot int; bb int; cur int; mn int;
  bet int; st int; street int; raises int; tot int := null; act text; unit int; x numeric := random(); mx int; pro jsonb;
begin
  select * into m from matches where id = p_id;
  if m.status <> 'playing' or m.state->>'phase' <> 'bet' or not pk_b(m.state, m.turn::text, 'bot') then return false; end if;
  s := m.state; u := m.turn::text; lvl := coalesce((s->'p'->u->>'lvl')::int, (m.settings->>'botLevel')::int);
  begin
    -- Stil: loose = spielt mehr Hände, agg = erhöht öfter, bluff = blufft öfter
    select v[1], v[2], v[3] into loose, agg, bluff from (select case right(u, 1) when '1' then array[0.10, 1.25, 0.10] when '2' then array[-0.08, 0.75, 0.02]
      when '3' then array[0.06, 1.5, 0.20] when '4' then array[-0.02, 1.0, 0.07] else array[0.16, 0.5, 0.03] end) t(v);
    if lvl = 1 then loose := loose + 0.1; agg := agg * 0.6; bluff := bluff * 0.5; end if;
    select array_agg(e::int) into h from match_private p, jsonb_array_elements_text(p.data->'hand') e where p.match_id = p_id and p.user_id = m.turn;
    select coalesce(array_agg(e::int), '{}') into bd from jsonb_array_elements_text(s->'board') e;
    n := pk_count(s, 'in') - 1;
    eq := case when lvl = 3 then 0 else poker_equity(h, bd, n, case lvl when 1 then 60 else 120 end) end;
    eq := greatest(0, least(1, eq + (random() - 0.5) * case lvl when 1 then 0.2 else 0.08 end));
    rel := eq * (n + 1);
    bb := (s->>'bb')::int; cur := (s->>'cur')::int; mn := (s->>'min')::int; street := (s->>'street')::int; raises := (s->>'raises')::int; unit := (m.settings->'levels'->>0)::int;
    bet := pk_n(s, u, 'bet'); st := pk_n(s, u, 'stack'); tocall := least(greatest(cur - bet, 0), st);
    select coalesce(sum(pk_n(s, y, 'in')), 0) + (s->>'dead')::int into pot from jsonb_array_elements_text(s->'order') y;
    odds := tocall::numeric / greatest(pot + tocall, 1); adj := eq;
    if lvl > 1 and tocall > 0 then -- wer viel setzt, hat meistens auch was
      if street = 0 then adj := adj - 0.02 * raises - case when tocall > 20 * bb then 0.12 when tocall > 8 * bb then 0.08 when tocall > 3 * bb then 0.03 else 0 end;
      else adj := adj - (0.02 + 0.13 * least(1.5, tocall::numeric / greatest(pot - tocall, 1)) + 0.05 * greatest(raises - 1, 0)); end if;
      rel := adj * (n + 1);
    end if;
    act := case when tocall = 0 then 'check' else 'fold' end;
    if lvl = 3 then
      pro := poker_pro(m, u, h, bd, loose, bluff); act := pro->>'act'; tot := (pro->>'tot')::int;
    elsif street = 0 and st + bet <= 9 * bb and lvl > 1 then
      if rel > 1.38 - loose then act := 'allin'; end if; -- kurzer Stack: alles oder nichts
    elsif street = 0 and raises = 0 then
      if rel > 1.5 - 0.1 * agg and x < 0.7 * agg then act := 'raise'; tot := round(bb * (2.3 + random()) + bb * greatest(pot / bb - 2, 0) * 0.6);
      elsif rel > 1.1 - loose then act := case when tocall = 0 then 'check' else 'call' end;
      elsif tocall > 0 and x < bluff * 0.4 then act := 'raise'; tot := bb * 3; end if;
    elsif street = 0 then
      if rel > 1.9 and raises < 3 and x < 0.5 * agg then act := 'raise'; tot := round(cur * (2.4 + random()));
      elsif adj > odds and rel > 1.22 - loose then act := 'call'; end if;
    elsif tocall = 0 then
      if rel > 1.5 - 0.1 * agg and x < least(0.95, 0.7 * agg) then act := 'raise'; tot := round(pot * (0.45 + random() * 0.4));
      elsif x < bluff then act := 'raise'; tot := round(pot * (0.4 + random() * 0.3)); end if;
    else
      if ((rel > 1.75 and eq > 0.62) or eq > 0.85) and raises < 3 and x < 0.55 * agg then act := 'raise'; tot := round(cur + (pot + tocall) * (0.6 + random() * 0.5));
      elsif adj > odds - loose * 0.3 or eq > 0.9 then act := 'call';
      elsif raises = 1 and x < bluff * 0.25 then act := 'raise'; tot := round(cur * 2.8); end if;
    end if;
    if act = 'raise' then
      mx := bet + st;
      if m.settings->>'limit' = 'pl' then mx := least(mx, cur + pot + tocall); end if;
      tot := greatest(cur + mn, (round(tot::numeric / unit) * unit)::int);
      if pk_count(s, 'act') < 2 or (pk_b(s, u, 'acted') and cur - bet < mn) then act := case when tocall = 0 then 'check' else 'call' end;
      elsif tot >= (bet + st) * 0.7 or tot > mx then act := 'allin'; end if;
    end if;
    perform poker_do(p_id, m.turn, act, tot);
  exception when others then
    raise warning 'Poker-Bot: %', sqlerrm;
    perform poker_do(p_id, m.turn, case when (s->>'cur')::int > pk_n(s, u, 'bet') then 'fold' else 'check' end);
  end;
  return true;
end $$;

-- ───────────── Statistik ─────────────
create or replace function public.poker_stats(p_me uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (select m.id, m.settings, m.state, p_me = any(m.winners) won from matches m join match_players p on p.match_id = m.id and p.user_id = p_me where m.game = 'poker' and m.status = 'finished'),
  h as materialized (select mv.data d, (mv.data->'hands'->p_me::text->>0)::int a, (mv.data->'hands'->p_me::text->>1)::int b, coalesce((mv.data->'won'->>p_me::text)::int, 0) w,
      coalesce((mv.data->'net'->>p_me::text)::int, 0) net, mv.data->'fold' ? p_me::text fold, mv.data->'vpip' ? p_me::text vpip, (mv.data->>'showdown')::boolean sd
    from match_moves mv join mine on mine.id = mv.match_id where mv.type = 'hand' and mv.data->'hands' ? p_me::text),
  c as (select count(*) n from h),
  sc as (select poker_score(array[a, b] || array(select e::int from jsonb_array_elements_text(d->'board') e)) s from h where not fold and jsonb_array_length(d->'board') = 5)
  select jsonb_build_object(
    'kpis', jsonb_build_array(
      jsonb_build_object('label', 'Hände gewonnen', 'value', coalesce(round(100.0 * (select count(*) from h where net > 0) / nullif((select n from c), 0)), 0) || ' %', 'sub', (select n from c) || ' Hände gespielt'),
      jsonb_build_object('label', 'Mitgegangen', 'value', coalesce(round(100.0 * (select count(*) from h where vpip) / nullif((select n from c), 0)), 0) || ' %', 'sub', 'freiwillig vor dem Flop'),
      jsonb_build_object('label', 'Showdown gewonnen', 'value', coalesce(round(100.0 * (select count(*) from h where sd and not fold and net > 0) / nullif((select count(*) from h where sd and not fold), 0)), 0) || ' %',
        'sub', (select count(*) from h where sd and not fold) || '× Karten gezeigt'),
      jsonb_build_object('label', 'Ohne Zeigen geholt', 'value', (select count(*) from h where not sd and net > 0)::text, 'sub', 'alle anderen haben gepasst'),
      jsonb_build_object('label', 'Turniersiege', 'value', (select count(*) from mine where won and settings->>'format' = 'tour')::text, 'sub', 'von ' || (select count(*) from mine where settings->>'format' = 'tour')),
      jsonb_build_object('label', 'Ø pro Hand', 'value', replace(coalesce(round((select avg(net::numeric / nullif((d->>'bb')::int, 0)) from h), 1), 0)::text, '.', ','), 'sub', 'in Big Blinds')),
    'luck', jsonb_build_object('title', 'Kartenglück', 'note', 'Deine Startkarten gegen die Statistik',
      'bars', jsonb_build_array(
        jsonb_build_object('label', 'Paar', 'actual', coalesce(round((select count(*) from h where a % 13 = b % 13)::numeric / nullif((select n from c), 0), 3), 0), 'expected', 0.059),
        jsonb_build_object('label', 'Mit Ass', 'actual', coalesce(round((select count(*) from h where 0 in (a % 13, b % 13))::numeric / nullif((select n from c), 0), 3), 0), 'expected', 0.149),
        jsonb_build_object('label', 'Eine Farbe', 'actual', coalesce(round((select count(*) from h where a / 13 = b / 13)::numeric / nullif((select n from c), 0), 3), 0), 'expected', 0.235))),
    'records', jsonb_build_array(
      jsonb_build_object('label', 'Bestes Blatt', 'value', coalesce((select poker_cat(max(s)) from sc), '–')),
      jsonb_build_object('label', 'Größter Pott', 'value', coalesce((select max(w) || ' Chips' from h where w > 0), '–'))))
$$;

-- Rückblick auf eine Partie, nur die eigenen Hände: am Ende und wenn man rausgeht
create or replace function public.poker_recap(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me text := auth.uid()::text; res jsonb;
begin
  if me is null or not exists (select 1 from match_players where match_id = p_id and user_id = me::uuid) then raise exception 'Nicht dein Spiel'; end if;
  with h as materialized (select mv.data d, (mv.data->>'n')::int n, (mv.data->'hands'->me->>0)::int a, (mv.data->'hands'->me->>1)::int b, coalesce((mv.data->'net'->>me)::int, 0) net,
      mv.data->'fold' ? me fold, mv.data->'vpip' ? me vpip, (mv.data->>'showdown')::boolean sd, coalesce((mv.data->>'bb')::int, 0) bb
    from match_moves mv where mv.match_id = p_id and mv.type = 'hand' and mv.data->'hands' ? me and mv.data->'net' ? me),
  k as (select h.*, poker_score(array[a, b] || array(select e::int from jsonb_array_elements_text(d->'board') e)) s from h where not fold and jsonb_array_length(d->'board') = 5),
  one as (
    select 'best' what, n, jsonb_build_object('score', s) x from (select * from k order by s desc, net desc limit 1) q
    union all select 'worst', n, jsonb_build_object('played', vpip or not fold) from (select * from h order by poker_top(a, b) desc, greatest(a % 13, b % 13), n limit 1) q
    union all select 'win', n, '{}' from (select * from h where net > 0 order by net desc, n limit 1) q
    union all select 'loss', n, '{}' from (select * from h where net < 0 order by net, n limit 1) q)
  select jsonb_build_object('hands', count(*), 'won', count(*) filter (where net > 0), 'vpip', count(*) filter (where vpip), 'showdowns', count(*) filter (where sd and not fold),
      'showdownsWon', count(*) filter (where sd and not fold and net > 0), 'quiet', count(*) filter (where not sd and net > 0),
      'pairs', count(*) filter (where a % 13 = b % 13), 'top', count(*) filter (where poker_top(a, b) <= 0.1), 'net', coalesce(sum(net), 0),
      'picks', coalesce((select jsonb_object_agg(o.what, jsonb_build_object('n', h.n, 'hand', jsonb_build_array(h.a, h.b), 'board', h.d->'board', 'net', h.net, 'fold', h.fold) || o.x) from one o join h on h.n = o.n), '{}'))
    into res from h;
  return res;
end $$;

-- Poker-Rangliste: alle echten Leute mit beendeten Partien
create or replace function public.poker_board() returns jsonb
language sql stable security definer set search_path = public as $$
  with p as (select mp.user_id u, m.id, m.settings->>'format' f, m.vs_bot, mp.user_id = any(coalesce(m.winners, '{}')) won, coalesce((mp.reward->>'net')::int, 0) net
      from matches m join match_players mp on mp.match_id = m.id join profiles pr on pr.id = mp.user_id
      where m.game = 'poker' and m.status = 'finished' and not pr.is_bot and (not is_test_account(pr.id) or is_test_account(auth.uid()))),
  h as (select p.u, count(*) n, count(*) filter (where (mv.data->'net'->>p.u::text)::int > 0) w,
      max(case when not mv.data->'fold' ? p.u::text and jsonb_array_length(mv.data->'board') = 5
        then poker_score(array(select e::int from jsonb_array_elements_text(mv.data->'hands'->p.u::text) e) || array(select e::int from jsonb_array_elements_text(mv.data->'board') e)) end) best
      from p join match_moves mv on mv.match_id = p.id and mv.type = 'hand' and mv.data->'net' ? p.u::text and mv.data->'hands' ? p.u::text group by p.u)
  select coalesce(jsonb_agg(jsonb_build_object('id', x.u, 'name', pr.display_name, 'me', x.u = auth.uid(), 'played', x.played, 'titles', x.titles, 'net', x.net,
      'hands', coalesce(h.n, 0), 'won', coalesce(h.w, 0), 'best', h.best) order by x.titles desc, x.net desc), '[]')
  from (select u, count(*) played, count(*) filter (where won and f = 'tour') titles, sum(net) net from p group by u) x join profiles pr on pr.id = x.u left join h on h.u = x.u
$$;

-- Gemeinsame Statistik: Poker dazu, Pott-Bilanz mit Nachkäufen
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
    m.stake, coalesce(m.stake + (p.reward->>'net')::int, (p.reward->>'pot')::int, 0),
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
                          when 'maumau' then maumau_stats(me) when 'slf' then slf_stats(me) when 'poker' then poker_stats(me) end)
  into res from t_ms;
  return res;
end $$;

-- ───────────── Push: auch an Tischen mit Bots, wenn mehrere Menschen mitspielen ─────────────
create or replace function public.match_solo(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select vs_bot from matches where id = p_id), false) and (select count(*) from match_players where match_id = p_id and not is_bot) < 2 $$;
create or replace function public.push_match(p_match uuid, u uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; others text; res text; t boolean;
begin
  select * into m from matches where id = p_match;
  if not found or match_solo(p_match) then return; end if;
  select string_agg(p.display_name, ', ' order by mp.seat) into others from match_players mp join profiles p on p.id = mp.user_id where mp.match_id = p_match and mp.user_id <> u;
  t := m.status = 'playing' and coalesce(m.turn = u, false);
  res := case when u = any(m.winners) then 'Du hast gewonnen! 🏆' when coalesce(cardinality(m.winners), 0) = 0 then 'Kein Sieger'
    else (select string_agg(display_name, ', ') from profiles where id = any(m.winners)) || ' gewinnt' end;
  perform push_say(u, p_kind, case m.game when 'ships' then 'Schiffe versenken' when 'schocken' then 'Schocken' when 'maumau' then 'Mau-Mau'
    when 'slf' then 'Stadt Land Fluss' when 'poker' then 'Poker' else m.game end, coalesce(others, '?'), t, res, 'match-' || p_match, '/match/' || p_match);
end $$;
create or replace function public.push_on_match_player() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from auth.uid() and exists (select 1 from matches where id = new.match_id and status = 'playing') and not match_solo(new.match_id) then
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
  if not found or match_solo(new.id) then return null; end if;
  delete from push_queue where tag = 'match-' || new.id and sent_at is null and created_at < now()
    and (m.status <> 'playing' or (m.turn is not null and user_id <> m.turn));
  for p in select * from match_players where match_id = new.id and not forfeited and not is_bot loop
    if old.status = 'waiting' and new.status = 'playing' then perform push_match(new.id, p.user_id, 'start');
    elsif new.status = 'finished' and old.status = 'playing' then perform push_match(new.id, p.user_id, 'end');
    elsif m.status = 'playing' and m.turn = p.user_id and old.turn is distinct from new.turn
      and not coalesce((m.state #>> array['p', p.user_id::text, 'away'])::boolean, false) then perform push_match(new.id, p.user_id, 'turn');
    end if;
  end loop;
  return null;
exception when others then raise warning 'Push: %', sqlerrm; return null;
end $$;
drop trigger if exists push_match on public.matches;
create constraint trigger push_match after update on public.matches deferrable initially deferred
  for each row when (old.status is distinct from new.status or old.turn is distinct from new.turn)
  execute function public.push_on_match();

-- Alle weg, während das Ergebnis der letzten Hand steht: nächste Hand trotzdem geben, damit der Nächste Bescheid bekommt
create or replace function public.poker_cron() returns void
language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  for x in select id from matches where game = 'poker' and status = 'playing' and not vs_bot and state->>'phase' = 'show' and deadline < now() - interval '30 seconds' loop
    perform match_tick(x);
  end loop;
end $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $c$select cron.schedule('poker-tick', '* * * * *', 'select public.poker_cron()')$c$;
  end if;
end $$;

-- ───────────── Shop: Pokertisch und Kartenblatt, neue Rückseiten für Mau-Mau und Poker ─────────────
insert into public.shop_items(id, kind, name, price, min_level, sort) values
  ('ptable:classic', 'saal', 'Casinogrün', 0, 1, 50),
  ('ptable:soelden', 'saal', 'Sölden', 300, 1, 51),
  ('ptable:blau', 'saal', 'Königsblau', 300, 1, 52),
  ('ptable:rot', 'saal', 'Bordeaux', 400, 1, 53),
  ('ptable:schwarz', 'saal', 'Schwarzer Samt', 600, 2, 54),
  ('ptable:lila', 'saal', 'Lila Lounge', 800, 2, 55),
  ('ptable:holz', 'saal', 'Hinterzimmer', 900, 3, 56),
  ('ptable:kiez', 'saal', 'Blau-Weiß', 1000, 3, 57),
  ('ptable:flamingo', 'saal', 'Flamingo', 1200, 4, 58),
  ('ptable:neon', 'saal', 'Neon', 2000, 5, 59),
  ('ptable:gold', 'saal', 'High Roller', 5000, 9, 60),
  ('deck:classic', 'saal', 'Klassisch', 0, 1, 61),
  ('deck:soelden', 'saal', 'Sölden', 300, 1, 62),
  ('deck:vier', 'saal', 'Vier Farben', 300, 1, 63),
  ('deck:gross', 'saal', 'Extragroß', 300, 1, 64),
  ('deck:vintage', 'saal', 'Saloon', 600, 2, 65),
  ('deck:nacht', 'saal', 'Nachtschicht', 900, 3, 66),
  ('deck:pastell', 'saal', 'Pastell', 900, 3, 67),
  ('deck:neon', 'saal', 'Neon', 1800, 5, 68),
  ('deck:gold', 'saal', 'Blattgold', 4000, 8, 69),
  ('cards:casino', 'saal', 'Casino Rot', 300, 1, 11),
  ('cards:casinoblau', 'saal', 'Casino Blau', 300, 1, 12),
  ('cards:schwarz', 'saal', 'Schwarzer Samt', 600, 2, 16),
  ('cards:herz', 'saal', 'Volles Herz', 600, 2, 16)
on conflict (id) do update set kind = excluded.kind, name = excluded.name, price = excluded.price, min_level = excluded.min_level, sort = excluded.sort;

create or replace function public.check_equip() returns trigger
language plpgsql security definer set search_path = public as $$
declare preset text; k text; v text;
begin
  if new.cup is distinct from old.cup and not owns(new.id, 'cup:' || new.cup) then
    raise exception 'Becher nicht freigeschaltet';
  end if;
  if new.background is distinct from old.background and not owns(new.id, 'bg:' || new.background) then
    raise exception 'Hintergrund nicht freigeschaltet';
  end if;
  if new.dice is distinct from old.dice then
    preset := nullif(new.dice->>'preset', '');
    if owns(new.id, 'feature:designer') then
      null; -- freie Gestaltung erlaubt
    elsif preset is null or not owns(new.id, 'dice:' || preset) then
      raise exception 'Würfel nicht freigeschaltet';
    else
      new.dice := jsonb_build_object('preset', preset); -- ohne Designer nur die Vorlage
    end if;
  end if;
  if new.gear is distinct from old.gear then
    if jsonb_typeof(new.gear) <> 'object' then raise exception 'Ungültig'; end if;
    for k, v in select key, value #>> '{}' from jsonb_each(new.gear) loop
      if k not in ('cards', 'fleet', 'deckel', 'tiles', 'felt', 'ptable', 'deck') then raise exception 'Unbekanntes Design'; end if;
      if v is null or not owns(new.id, k || ':' || v) then raise exception 'Design nicht freigeschaltet'; end if;
    end loop;
  end if;
  return new;
end $$;

-- ───────────── Rechte ─────────────
do $$ declare f text; begin
  foreach f in array array['poker_straight(int)', 'poker_score(int[])', 'poker_cat(int)', 'pk_n(jsonb,text,text)', 'pk_b(jsonb,text,text)', 'pk_set(jsonb,text,jsonb)', 'pk_idx(jsonb,text)',
    'pk_after(jsonb,int,text)', 'pk_count(jsonb,text)', 'pk_pay(jsonb,text,int)', 'pk_int(jsonb,int,int,int)', 'poker_settings(jsonb,int,text)', 'poker_init(uuid)', 'poker_deal(uuid)',
    'poker_advance(uuid,jsonb,int)', 'poker_do(uuid,uuid,text,int,boolean)', 'poker_end(uuid,jsonb,int)', 'poker_can_rebuy(jsonb,jsonb,text)', 'poker_seat(uuid)', 'poker_timeout(uuid)',
    'poker_pay_out(uuid,uuid,int)', 'poker_leave(uuid,uuid)', 'poker_on_leave(uuid,uuid)', 'poker_finish(uuid,jsonb)', 'poker_equity(int[],int[],int,int)', 'poker_top(int,int)', 'poker_equity_range(int[],int[],numeric[],numeric[],int)', 'poker_pro(matches,text,int[],int[],numeric,numeric)', 'poker_bot_move(uuid)',
    'poker_stats(uuid)', 'poker_cron()', 'match_take_stake(uuid,uuid)', 'match_solo(uuid)', 'match_abort(uuid,text)', 'push_match(uuid,uuid,text)', 'push_on_match_player()', 'push_on_match()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['poker_act(uuid,text,int,int)', 'poker_next(uuid)', 'poker_rebuy(uuid)', 'poker_show(uuid)', 'poker_time(uuid)', 'poker_back(uuid)', 'poker_recap(uuid)', 'poker_board()',
    'match_create(text,text,jsonb,uuid[],int,int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
