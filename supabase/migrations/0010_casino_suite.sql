-- Casino-Paket: Rakete, Minenfeld, Plinko, Höher/Tiefer, Blackjack, Würfelpoker, Rubbellose,
-- Coin-Duell, Bärenrennen, Jackpot-Topf. Alles serverseitig, Geheimnisse (Minen, Deck, Absturzpunkt) nie beim Client.

-- ───────────── Gemeinsame Bausteine ─────────────
create table if not exists public.casino_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  bet int not null,
  state jsonb not null,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists casino_sessions_open on public.casino_sessions(user_id, game) where status = 'open';
alter table public.casino_sessions enable row level security; -- kein Direktzugriff, nur über RPCs
revoke all on public.casino_sessions from anon, authenticated;

-- Einsatz abziehen (mit Prüfungen)
create or replace function public.cas_take(p_user uuid, p_bet int) returns int
language plpgsql security definer set search_path = public as $$
declare bal int;
begin
  if p_user is null then raise exception 'Nicht eingeloggt'; end if;
  if p_bet is null or p_bet < 1 then raise exception 'Mindesteinsatz 1 Coin'; end if;
  if p_bet > 10000 then raise exception 'Höchsteinsatz 10.000 Coins'; end if;
  select coins into bal from profiles where id = p_user for update;
  if bal < p_bet then raise exception 'Nicht genug Coins'; end if;
  update profiles set coins = coins - p_bet where id = p_user returning coins into bal;
  return bal;
end $$;

-- Auszahlen + protokollieren (amount = Auszahlung − Gesamteinsatz)
create or replace function public.cas_pay(p_user uuid, p_game text, p_bet int, p_payout int, p_meta jsonb default '{}'::jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare bal int;
begin
  update profiles set coins = coins + greatest(p_payout, 0) where id = p_user returning coins into bal;
  insert into coin_log(user_id, amount, reason, meta)
    values (p_user, greatest(p_payout, 0) - p_bet, 'casino:' || p_game, coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('bet', p_bet));
  return bal;
end $$;

-- ───────────── Jackpot-Topf ─────────────
create table if not exists public.casino_jackpot (
  id int primary key default 1 check (id = 1),
  pot int not null default 5000,
  updated_at timestamptz not null default now()
);
insert into public.casino_jackpot(id, pot) values (1, 5000) on conflict do nothing;
create table if not exists public.jackpot_wins (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount int not null,
  game text not null,
  created_at timestamptz not null default now()
);
alter table public.casino_jackpot enable row level security;
alter table public.jackpot_wins enable row level security;
drop policy if exists jackpot_read on public.casino_jackpot;
create policy jackpot_read on public.casino_jackpot for select to authenticated using (true);
drop policy if exists jackpot_wins_read on public.jackpot_wins;
create policy jackpot_wins_read on public.jackpot_wins for select to authenticated using (true);
revoke all on public.casino_jackpot, public.jackpot_wins from anon, authenticated;
grant select on public.casino_jackpot, public.jackpot_wins to authenticated;

-- Jeder Einsatz füllt den Topf (1 %, von der Bank) und hat eine kleine Chance auf den ganzen Topf
create or replace function public.jackpot_tick(p_user uuid, p_bet int, p_game text) returns int
language plpgsql security definer set search_path = public as $$
declare pot_now int;
begin
  update casino_jackpot set pot = pot + greatest(1, p_bet / 100), updated_at = now() where id = 1 returning pot into pot_now;
  if random() < p_bet / 200000.0 then
    update casino_jackpot set pot = 5000, updated_at = now() where id = 1;
    update profiles set coins = coins + pot_now where id = p_user;
    insert into coin_log(user_id, amount, reason, meta) values (p_user, pot_now, 'jackpot', jsonb_build_object('game', p_game));
    insert into jackpot_wins(user_id, amount, game) values (p_user, pot_now, p_game);
    return pot_now;
  end if;
  return 0;
end $$;

-- ───────────── 🚀 Rakete (Crash) ─────────────
-- Multiplikator m(t) = e^(0.15·t). Absturzpunkt: P(≥x) = 0.99/x  → 99 % Auszahlung bei jeder Strategie.
create or replace function public.crash_mult(p_start float) returns numeric
language sql volatile as $$
  select floor(100 * exp(0.15 * greatest(0, extract(epoch from clock_timestamp())::float - p_start)))::numeric / 100.0
$$;

create or replace function public.crash_resolve(s casino_sessions, p_cashout boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cp numeric := (s.state->>'crash')::numeric; auto numeric := (s.state->>'auto')::numeric;
        m numeric := crash_mult((s.state->>'start')::float); payout int; bal int;
begin
  -- Auto-Ausstieg erreicht (vor dem Absturz)
  if auto is not null and auto < cp and m >= auto then
    payout := floor(s.bet * auto);
    update casino_sessions set status = 'cashed', updated_at = now(), state = state || jsonb_build_object('at', auto) where id = s.id;
    bal := cas_pay(s.user_id, 'crash', s.bet, payout, jsonb_build_object('at', auto, 'crash', cp));
    return jsonb_build_object('status', 'cashed', 'at', auto, 'crash', cp, 'payout', payout, 'coins', bal);
  end if;
  if m >= cp then
    update casino_sessions set status = 'lost', updated_at = now() where id = s.id;
    bal := cas_pay(s.user_id, 'crash', s.bet, 0, jsonb_build_object('crash', cp));
    return jsonb_build_object('status', 'lost', 'crash', cp, 'payout', 0, 'coins', bal);
  end if;
  if p_cashout then
    payout := floor(s.bet * m);
    update casino_sessions set status = 'cashed', updated_at = now(), state = state || jsonb_build_object('at', m) where id = s.id;
    bal := cas_pay(s.user_id, 'crash', s.bet, payout, jsonb_build_object('at', m, 'crash', cp));
    return jsonb_build_object('status', 'cashed', 'at', m, 'crash', cp, 'payout', payout, 'coins', bal);
  end if;
  return jsonb_build_object('status', 'running', 'mult', m);
end $$;

create or replace function public.crash_start(p_bet int, p_auto numeric default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; cp numeric; sid uuid; jp int; s casino_sessions; st float;
begin
  if p_auto is not null and (p_auto < 1.01 or p_auto > 1000) then raise exception 'Auto-Ausstieg 1,01× bis 1000×'; end if;
  for s in select * from casino_sessions where user_id = me and game = 'crash' and status = 'open' for update loop
    perform crash_resolve(s, false);
    update casino_sessions set status = 'lost' where id = s.id and status = 'open';
  end loop;
  bal := cas_take(me, p_bet);
  cp := least(1000, greatest(1.0, floor(99.0 / (1 - random())) / 100.0));
  st := extract(epoch from clock_timestamp());
  insert into casino_sessions(user_id, game, bet, state)
    values (me, 'crash', p_bet, jsonb_build_object('crash', cp, 'start', st, 'auto', p_auto)) returning id into sid;
  jp := jackpot_tick(me, p_bet, 'crash');
  return jsonb_build_object('id', sid, 'start', st, 'serverNow', extract(epoch from clock_timestamp()), 'coins', bal + jp, 'jackpot', jp);
end $$;

create or replace function public.crash_check(p_id uuid, p_cashout boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions;
begin
  select * into s from casino_sessions where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Runde nicht gefunden'; end if;
  if s.status <> 'open' then
    return jsonb_build_object('status', s.status, 'crash', s.state->'crash', 'at', s.state->'at');
  end if;
  return crash_resolve(s, p_cashout);
end $$;

-- ───────────── 💣 Minenfeld ─────────────
create or replace function public.mines_mult(p_mines int, p_k int) returns numeric
language plpgsql immutable as $$
declare m numeric := 0.99; i int;
begin
  for i in 0..p_k - 1 loop m := m * (25 - i)::numeric / (25 - p_mines - i); end loop;
  return case when p_k = 0 then 1 else round(m, 4) end;
end $$;

create or replace function public.mines_view(s casino_sessions, reveal boolean) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', s.id, 'bet', s.bet, 'mines', (s.state->>'m')::int, 'picks', s.state->'picks',
    'mult', mines_mult((s.state->>'m')::int, jsonb_array_length(s.state->'picks')),
    'next', mines_mult((s.state->>'m')::int, jsonb_array_length(s.state->'picks') + 1),
    'status', s.status) || case when reveal then jsonb_build_object('minePos', s.state->'pos') else '{}'::jsonb end
$$;

create or replace function public.mines_cashout(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; k int; payout int; bal int;
begin
  select * into s from casino_sessions where id = p_id and user_id = auth.uid() and game = 'mines' for update;
  if not found or s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  k := jsonb_array_length(s.state->'picks');
  if k = 0 then raise exception 'Erst ein Feld aufdecken'; end if;
  payout := floor(s.bet * mines_mult((s.state->>'m')::int, k));
  update casino_sessions set status = 'cashed', updated_at = now() where id = s.id returning * into s;
  bal := cas_pay(s.user_id, 'mines', s.bet, payout, jsonb_build_object('mines', s.state->'m', 'picks', k));
  return mines_view(s, true) || jsonb_build_object('payout', payout, 'coins', bal);
end $$;

create or replace function public.mines_start(p_bet int, p_mines int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; s casino_sessions; jp int;
begin
  if p_mines is null or p_mines not between 1 and 24 then raise exception '1 bis 24 Minen'; end if;
  -- offene Runde: mit Treffern auszahlen, ohne Treffer Einsatz zurück
  for s in select * from casino_sessions where user_id = me and game = 'mines' and status = 'open' for update loop
    if jsonb_array_length(s.state->'picks') > 0 then perform mines_cashout(s.id);
    else update casino_sessions set status = 'refunded' where id = s.id; update profiles set coins = coins + s.bet where id = me; end if;
  end loop;
  bal := cas_take(me, p_bet);
  insert into casino_sessions(user_id, game, bet, state) values (me, 'mines', p_bet, jsonb_build_object('m', p_mines, 'picks', '[]'::jsonb,
    'pos', (select jsonb_agg(c) from (select c from generate_series(0, 24) c order by random() limit p_mines) x))) returning * into s;
  jp := jackpot_tick(me, p_bet, 'mines');
  return mines_view(s, false) || jsonb_build_object('coins', bal + jp, 'jackpot', jp);
end $$;

create or replace function public.mines_reveal(p_id uuid, p_cell int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; bal int; k int;
begin
  select * into s from casino_sessions where id = p_id and user_id = auth.uid() and game = 'mines' for update;
  if not found or s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  if p_cell is null or p_cell not between 0 and 24 then raise exception 'Ungültiges Feld'; end if;
  if s.state->'picks' @> to_jsonb(p_cell) then raise exception 'Schon aufgedeckt'; end if;
  if s.state->'pos' @> to_jsonb(p_cell) then
    update casino_sessions set status = 'lost', updated_at = now(), state = state || jsonb_build_object('boom', p_cell) where id = s.id returning * into s;
    bal := cas_pay(s.user_id, 'mines', s.bet, 0, jsonb_build_object('mines', s.state->'m'));
    return mines_view(s, true) || jsonb_build_object('boom', p_cell, 'payout', 0, 'coins', bal);
  end if;
  update casino_sessions set state = jsonb_set(state, '{picks}', (state->'picks') || to_jsonb(p_cell)), updated_at = now()
    where id = s.id returning * into s;
  k := jsonb_array_length(s.state->'picks');
  if k = 25 - (s.state->>'m')::int then return mines_cashout(s.id); end if;
  return mines_view(s, false);
end $$;

-- ───────────── 🔺 Plinko (12 Reihen, ~99 %) ─────────────
create or replace function public.plinko_play(p_bet int, p_risk text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; path int[] := '{}'; slot int := 0; i int; b int; mult numeric; payout int; jp int;
  t numeric[];
begin
  t := case p_risk
    when 'low' then '{10,3,1.6,1.4,1.1,1,0.5,1,1.1,1.4,1.6,3,10}'::numeric[]
    when 'mid' then '{33,11,4,2,1.1,0.6,0.3,0.6,1.1,2,4,11,33}'::numeric[]
    when 'high' then '{170,24,8.1,2,0.7,0.2,0.2,0.2,0.7,2,8.1,24,170}'::numeric[]
    else null end;
  if t is null then raise exception 'Risiko: low, mid oder high'; end if;
  bal := cas_take(me, p_bet);
  for i in 1..12 loop b := floor(random() * 2)::int; path := path || b; slot := slot + b; end loop;
  mult := t[slot + 1];
  payout := floor(p_bet * mult);
  bal := cas_pay(me, 'plinko', p_bet, payout, jsonb_build_object('slot', slot, 'risk', p_risk));
  jp := jackpot_tick(me, p_bet, 'plinko');
  return jsonb_build_object('path', to_jsonb(path), 'slot', slot, 'mult', mult, 'payout', payout, 'bet', p_bet, 'coins', bal + jp, 'jackpot', jp);
end $$;

-- ───────────── ⬆️ Höher/Tiefer ─────────────
create or replace function public.hilo_view(s casino_sessions) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', s.id, 'bet', s.bet, 'card', s.state->'card', 'history', s.state->'history',
    'mult', s.state->'mult', 'steps', s.state->'steps', 'status', s.status,
    'up', case when (s.state->>'card')::int < 14 then round(0.99 * 13 / (14 - (s.state->>'card')::int), 2) end,
    'down', case when (s.state->>'card')::int > 2 then round(0.99 * 13 / ((s.state->>'card')::int - 2), 2) end)
$$;

create or replace function public.hilo_cashout(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; payout int; bal int;
begin
  select * into s from casino_sessions where id = p_id and user_id = auth.uid() and game = 'hilo' for update;
  if not found or s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  if (s.state->>'steps')::int = 0 then raise exception 'Erst einmal raten'; end if;
  payout := floor(s.bet * (s.state->>'mult')::numeric);
  update casino_sessions set status = 'cashed', updated_at = now() where id = s.id returning * into s;
  bal := cas_pay(s.user_id, 'hilo', s.bet, payout, jsonb_build_object('steps', s.state->'steps'));
  return hilo_view(s) || jsonb_build_object('payout', payout, 'coins', bal);
end $$;

create or replace function public.hilo_start(p_bet int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; s casino_sessions; c int := 2 + floor(random() * 13)::int; jp int;
begin
  for s in select * from casino_sessions where user_id = me and game = 'hilo' and status = 'open' for update loop
    if (s.state->>'steps')::int > 0 then perform hilo_cashout(s.id);
    else update casino_sessions set status = 'refunded' where id = s.id; update profiles set coins = coins + s.bet where id = me; end if;
  end loop;
  bal := cas_take(me, p_bet);
  insert into casino_sessions(user_id, game, bet, state)
    values (me, 'hilo', p_bet, jsonb_build_object('card', c, 'mult', 1, 'steps', 0, 'history', jsonb_build_array(c))) returning * into s;
  jp := jackpot_tick(me, p_bet, 'hilo');
  return hilo_view(s) || jsonb_build_object('coins', bal + jp, 'jackpot', jp);
end $$;

create or replace function public.hilo_guess(p_id uuid, p_dir text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; c int; n int := 2 + floor(random() * 13)::int; fav int; win boolean; bal int;
begin
  select * into s from casino_sessions where id = p_id and user_id = auth.uid() and game = 'hilo' for update;
  if not found or s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  c := (s.state->>'card')::int;
  if p_dir = 'up' then fav := 14 - c; win := n > c;
  elsif p_dir = 'down' then fav := c - 2; win := n < c;
  else raise exception 'Höher oder tiefer?'; end if;
  if fav = 0 then raise exception 'Unmöglich – andere Richtung wählen'; end if;
  if win then
    update casino_sessions set updated_at = now(), state = state || jsonb_build_object('card', n,
      'mult', round((state->>'mult')::numeric * 0.99 * 13 / fav, 4), 'steps', (state->>'steps')::int + 1,
      'history', (state->'history') || to_jsonb(n)) where id = s.id returning * into s;
    return hilo_view(s) || jsonb_build_object('drawn', n, 'win', true);
  end if;
  update casino_sessions set status = 'lost', updated_at = now(), state = state || jsonb_build_object('history', (state->'history') || to_jsonb(n))
    where id = s.id returning * into s;
  bal := cas_pay(s.user_id, 'hilo', s.bet, 0, jsonb_build_object('steps', s.state->'steps'));
  return hilo_view(s) || jsonb_build_object('drawn', n, 'win', false, 'payout', 0, 'coins', bal);
end $$;

-- ───────────── 🃏 Blackjack (6 Decks, Dealer steht auf 17, BJ 3:2) ─────────────
create or replace function public.bj_val(cards jsonb) returns int
language plpgsql immutable as $$
declare s int := 0; aces int := 0; c int; r int;
begin
  for c in select value::int from jsonb_array_elements_text(cards) loop
    r := c % 13 + 1;
    if r = 1 then aces := aces + 1; s := s + 1; elsif r >= 10 then s := s + 10; else s := s + r; end if;
  end loop;
  if aces > 0 and s + 10 <= 21 then s := s + 10; end if;
  return s;
end $$;

create or replace function public.bj_view(s casino_sessions) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', s.id, 'status', s.status, 'active', s.state->'active',
    'hands', (select jsonb_agg(h || jsonb_build_object('value', bj_val(h->'cards'))) from jsonb_array_elements(s.state->'hands') h),
    'dealer', case when s.status = 'open' then jsonb_build_array(s.state->'dealer'->0) else s.state->'dealer' end,
    'dealerValue', case when s.status = 'open' then bj_val(jsonb_build_array(s.state->'dealer'->0)) else bj_val(s.state->'dealer') end,
    'result', s.state->'result')
$$;

create or replace function public.bj_draw(st jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object('card', st->'deck'->0, 'deck', (st->'deck') - 0)
$$;

-- Dealer spielt, alle Hände abrechnen
create or replace function public.bj_settle(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; st jsonb; d jsonb; dv int; h jsonb; i int := 0; pv int; stake int := 0; payout int := 0; res jsonb := '[]'::jsonb; r text; bal int; all_bust boolean := true; nat boolean;
begin
  select * into s from casino_sessions where id = p_id for update;
  st := s.state;
  for h in select * from jsonb_array_elements(st->'hands') loop
    if bj_val(h->'cards') <= 21 then all_bust := false; end if;
  end loop;
  -- Dealer zieht bis 17 (nur wenn noch jemand im Spiel ist)
  if not all_bust then
    while bj_val(st->'dealer') < 17 loop
      d := bj_draw(st); st := jsonb_set(st, '{deck}', d->'deck'); st := jsonb_set(st, '{dealer}', (st->'dealer') || (d->'card'));
    end loop;
  end if;
  dv := bj_val(st->'dealer');
  for h in select * from jsonb_array_elements(st->'hands') loop
    pv := bj_val(h->'cards');
    nat := jsonb_array_length(st->'hands') = 1 and jsonb_array_length(h->'cards') = 2 and pv = 21;
    stake := stake + (h->>'bet')::int;
    if pv > 21 then r := 'bust';
    elsif nat and not (jsonb_array_length(st->'dealer') = 2 and dv = 21) then r := 'blackjack'; payout := payout + floor((h->>'bet')::int * 2.5);
    elsif dv > 21 or pv > dv then r := 'win'; payout := payout + (h->>'bet')::int * 2;
    elsif pv = dv then r := 'push'; payout := payout + (h->>'bet')::int;
    else r := 'lose'; end if;
    res := res || to_jsonb(r);
  end loop;
  st := st || jsonb_build_object('result', res, 'payout', payout);
  update casino_sessions set status = 'done', state = st, updated_at = now() where id = s.id returning * into s;
  bal := cas_pay(s.user_id, 'blackjack', stake, payout, jsonb_build_object('result', res));
  return bj_view(s) || jsonb_build_object('payout', payout, 'stake', stake, 'coins', bal);
end $$;

-- Zur nächsten offenen Hand oder abrechnen
create or replace function public.bj_next(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; i int; n int;
begin
  select * into s from casino_sessions where id = p_id for update;
  n := jsonb_array_length(s.state->'hands');
  for i in 0..n - 1 loop
    if not (s.state->'hands'->i->>'done')::boolean then
      update casino_sessions set state = jsonb_set(state, '{active}', to_jsonb(i)) where id = p_id returning * into s;
      return bj_view(s);
    end if;
  end loop;
  return bj_settle(p_id);
end $$;

create or replace function public.bj_start(p_bet int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; deck jsonb; st jsonb; s casino_sessions; jp int; pv int; dv int;
begin
  for s in select * from casino_sessions where user_id = me and game = 'blackjack' and status = 'open' for update loop
    update casino_sessions set state = jsonb_set(state, '{hands}', (select jsonb_agg(h || '{"done":true}'::jsonb) from jsonb_array_elements(state->'hands') h)) where id = s.id;
    perform bj_settle(s.id);
  end loop;
  bal := cas_take(me, p_bet);
  select jsonb_agg(c order by random()) into deck from generate_series(0, 311) g, lateral (select g % 52 as c) x;
  st := jsonb_build_object('deck', deck, 'dealer', jsonb_build_array(deck->1, deck->3),
    'hands', jsonb_build_array(jsonb_build_object('cards', jsonb_build_array(deck->0, deck->2), 'bet', p_bet, 'done', false, 'doubled', false)),
    'active', 0);
  st := jsonb_set(st, '{deck}', (st->'deck') - 0 - 0 - 0 - 0);
  insert into casino_sessions(user_id, game, bet, state) values (me, 'blackjack', p_bet, st) returning * into s;
  jp := jackpot_tick(me, p_bet, 'blackjack');
  pv := bj_val(st->'hands'->0->'cards'); dv := bj_val(st->'dealer');
  if pv = 21 or dv = 21 then
    update casino_sessions set state = jsonb_set(state, '{hands,0,done}', 'true') where id = s.id;
    return bj_settle(s.id) || jsonb_build_object('jackpot', jp);
  end if;
  return bj_view(s) || jsonb_build_object('coins', bal + jp, 'jackpot', jp);
end $$;

create or replace function public.bj_action(p_id uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; st jsonb; a int; h jsonb; d jsonb; v int; bal int; r int; aces boolean;
begin
  select * into s from casino_sessions where id = p_id and user_id = auth.uid() and game = 'blackjack' for update;
  if not found or s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  st := s.state; a := (st->>'active')::int; h := st->'hands'->a;
  if p_action = 'hit' then
    d := bj_draw(st); st := jsonb_set(st, '{deck}', d->'deck');
    h := jsonb_set(h, '{cards}', (h->'cards') || (d->'card'));
    if bj_val(h->'cards') >= 21 then h := jsonb_set(h, '{done}', 'true'); end if;
  elsif p_action = 'stand' then
    h := jsonb_set(h, '{done}', 'true');
  elsif p_action = 'double' then
    if jsonb_array_length(h->'cards') <> 2 then raise exception 'Verdoppeln nur mit 2 Karten'; end if;
    bal := cas_take(s.user_id, (h->>'bet')::int);
    d := bj_draw(st); st := jsonb_set(st, '{deck}', d->'deck');
    h := h || jsonb_build_object('cards', (h->'cards') || (d->'card'), 'bet', (h->>'bet')::int * 2, 'doubled', true, 'done', true);
  elsif p_action = 'split' then
    if jsonb_array_length(st->'hands') <> 1 or jsonb_array_length(h->'cards') <> 2 then raise exception 'Teilen nur am Anfang'; end if;
    r := least(10, (h->'cards'->>0)::int % 13 + 1);
    if r <> least(10, (h->'cards'->>1)::int % 13 + 1) then raise exception 'Teilen nur bei gleichem Wert'; end if;
    bal := cas_take(s.user_id, (h->>'bet')::int);
    aces := r = 1;
    d := bj_draw(st); st := jsonb_set(st, '{deck}', d->'deck');
    st := jsonb_set(st, '{hands}', jsonb_build_array(
      jsonb_build_object('cards', jsonb_build_array(h->'cards'->0, d->'card'), 'bet', h->'bet', 'done', aces, 'doubled', false, 'split', true)));
    d := bj_draw(st); st := jsonb_set(st, '{deck}', d->'deck');
    st := jsonb_set(st, '{hands}', (st->'hands') || jsonb_build_array(
      jsonb_build_object('cards', jsonb_build_array(h->'cards'->1, d->'card'), 'bet', h->'bet', 'done', aces, 'doubled', false, 'split', true)));
    update casino_sessions set state = st, updated_at = now() where id = s.id;
    return bj_next(s.id);
  else
    raise exception 'Unbekannte Aktion';
  end if;
  st := jsonb_set(st, array['hands', a::text], h);
  update casino_sessions set state = st, updated_at = now() where id = s.id;
  if (h->>'done')::boolean then return bj_next(s.id); end if;
  select * into s from casino_sessions where id = p_id;
  return bj_view(s);
end $$;

-- ───────────── 🎲 Würfelpoker gegen die Bank ─────────────
-- Wertung: 7 Kniffel, 6 Poker, 5 Full House, 4 Straße, 3 Drilling, 2 Zwei Paare, 1 Paar, 0 nichts
create or replace function public.dp_rank(d int[]) returns jsonb
language plpgsql immutable as $$
declare c int[] := '{0,0,0,0,0,0}'; v int; cat int; key text := ''; grp record; names text[] := '{Nichts,Paar,Zwei Paare,Drilling,Straße,Full House,Poker,Kniffel}';
begin
  foreach v in array d loop c[v] := c[v] + 1; end loop;
  cat := case
    when 5 = any(c) then 7 when 4 = any(c) then 6
    when 3 = any(c) and 2 = any(c) then 5
    when (c[1] = 1 and c[2] = 1 and c[3] = 1 and c[4] = 1 and c[5] = 1) or (c[2] = 1 and c[3] = 1 and c[4] = 1 and c[5] = 1 and c[6] = 1) then 4
    when 3 = any(c) then 3
    when (select count(*) from unnest(c) x where x = 2) = 2 then 2
    when 2 = any(c) then 1 else 0 end;
  for grp in select i, c[i] n from generate_series(1, 6) i where c[i] > 0 order by c[i] desc, i desc loop
    key := key || repeat(grp.i::text, grp.n);
  end loop;
  return jsonb_build_object('score', cat * 1000000 + key::int, 'cat', cat, 'name', names[cat + 1]);
end $$;

create or replace function public.dp_roll(keep int[]) returns int[]
language plpgsql volatile as $$
declare r int[] := coalesce(keep, '{}');
begin
  while coalesce(array_length(r, 1), 0) < 5 loop r := r || (1 + floor(random() * 6)::int); end loop;
  return r;
end $$;

create or replace function public.dp_dealer() returns jsonb
language plpgsql volatile set search_path = public as $$
declare d int[] := dp_roll(null); first int[]; c int[] := '{0,0,0,0,0,0}'; v int; best int := 0; keep int[] := '{}'; rk jsonb;
begin
  first := d;
  rk := dp_rank(d);
  if (rk->>'cat')::int not in (4, 5, 7) then
    foreach v in array d loop c[v] := c[v] + 1; end loop;
    for v in 1..6 loop if c[v] > coalesce(c[best], 0) or (c[v] = c[best] and c[v] > 1) then best := v; end if; end loop;
    if c[best] >= 2 then
      select array_agg(x) into keep from unnest(d) x where x = best or (c[x] >= 2 and (rk->>'cat')::int = 2);
    end if;
    d := dp_roll(keep);
  end if;
  return jsonb_build_object('first', to_jsonb(first), 'dice', to_jsonb(d), 'rank', dp_rank(d));
end $$;

create or replace function public.dp_start(p_bet int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; s casino_sessions; d int[] := dp_roll(null); jp int;
begin
  for s in select * from casino_sessions where user_id = me and game = 'dicepoker' and status = 'open' for update loop
    perform dp_finish(s.id, null);
  end loop;
  bal := cas_take(me, p_bet);
  insert into casino_sessions(user_id, game, bet, state) values (me, 'dicepoker', p_bet, jsonb_build_object('dice', to_jsonb(d))) returning * into s;
  jp := jackpot_tick(me, p_bet, 'dicepoker');
  return jsonb_build_object('id', s.id, 'dice', to_jsonb(d), 'rank', dp_rank(d), 'coins', bal + jp, 'jackpot', jp);
end $$;

-- Einmal nachwürfeln (held = welche behalten) oder stehen bleiben (held = null), dann spielt die Bank
create or replace function public.dp_finish(p_id uuid, p_held boolean[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; d int[]; keep int[] := '{}'; i int; me_r jsonb; dl jsonb; payout int; res text; bal int;
begin
  select * into s from casino_sessions where id = p_id and user_id = coalesce(auth.uid(), user_id) and game = 'dicepoker' for update;
  if not found or s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  select array_agg(x::int) into d from jsonb_array_elements_text(s.state->'dice') x;
  if p_held is not null then
    if array_length(p_held, 1) <> 5 then raise exception 'Ungültig'; end if;
    for i in 1..5 loop if p_held[i] then keep := keep || d[i]; end if; end loop;
    d := dp_roll(keep);
  end if;
  me_r := dp_rank(d);
  dl := dp_dealer();
  if (me_r->>'score')::int > (dl->'rank'->>'score')::int then res := 'win'; payout := s.bet * 2;
  elsif (me_r->>'score')::int = (dl->'rank'->>'score')::int then res := 'push'; payout := s.bet;
  else res := 'lose'; payout := 0; end if;
  update casino_sessions set status = 'done', updated_at = now(), state = state || jsonb_build_object('final', to_jsonb(d), 'dealer', dl, 'result', res) where id = s.id;
  bal := cas_pay(s.user_id, 'dicepoker', s.bet, payout, jsonb_build_object('result', res));
  return jsonb_build_object('dice', to_jsonb(d), 'rank', me_r, 'dealer', dl, 'result', res, 'payout', payout, 'coins', bal);
end $$;

-- ───────────── 🎟️ Rubbellose ─────────────
create or replace function public.scratch_play(p_price int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; r float := random(); tier int := -1; mult int := 0; syms text[] := '{clover,bear,ball,crown,diamond,trophy}';
  mults int[] := '{1,2,5,10,25,100}'; grid text[]; pool text[] := '{}'; i int; payout int; jp int; s text;
begin
  if p_price not in (10, 50, 200) then raise exception 'Lose gibt es für 10, 50 oder 200 Coins'; end if;
  bal := cas_take(me, p_price);
  tier := case when r < 0.0012 then 6 when r < 0.0062 then 5 when r < 0.0212 then 4 when r < 0.0612 then 3
               when r < 0.1612 then 2 when r < 0.3412 then 1 else 0 end;
  -- Füller: jedes andere Symbol höchstens 2×, damit es nur eine Dreierreihe gibt
  for i in 1..6 loop if i <> tier then pool := pool || syms[i] || syms[i]; end if; end loop;
  select array_agg(x order by random()) into pool from unnest(pool) x;
  if tier > 0 then
    grid := array[syms[tier], syms[tier], syms[tier]] || pool[1:6];
    mult := mults[tier];
  else
    grid := pool[1:9];
  end if;
  select array_agg(x order by random()) into grid from unnest(grid) x;
  payout := p_price * mult;
  bal := cas_pay(me, 'scratch', p_price, payout, jsonb_build_object('tier', tier, 'price', p_price));
  jp := jackpot_tick(me, p_price, 'scratch');
  return jsonb_build_object('grid', to_jsonb(grid), 'win', case when tier > 0 then syms[tier] end, 'mult', mult, 'payout', payout, 'bet', p_price, 'coins', bal + jp, 'jackpot', jp);
end $$;

-- ───────────── ⚔️ Coin-Duell (Spieler gegen Spieler, kein Hausanteil) ─────────────
create table if not exists public.coin_duels (
  id uuid primary key default gen_random_uuid(),
  challenger uuid not null references public.profiles(id) on delete cascade,
  opponent uuid not null references public.profiles(id) on delete cascade,
  amount int not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'declined', 'cancelled', 'done')),
  c_roll int[], o_roll int[], rounds jsonb, winner uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists coin_duels_opp on public.coin_duels(opponent, status);
create index if not exists coin_duels_ch on public.coin_duels(challenger, status);
alter table public.coin_duels enable row level security;
drop policy if exists duels_read on public.coin_duels;
create policy duels_read on public.coin_duels for select to authenticated using (challenger = (select auth.uid()) or opponent = (select auth.uid()));
revoke all on public.coin_duels from anon, authenticated;
grant select on public.coin_duels to authenticated;

create or replace function public.duel_challenge(p_opponent uuid, p_amount int) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_id uuid;
begin
  if p_opponent = me then raise exception 'Nicht gegen dich selbst'; end if;
  if not exists (select 1 from profiles where profiles.id = p_opponent) then raise exception 'Spieler nicht gefunden'; end if;
  perform cas_take(me, p_amount);
  insert into coin_duels(challenger, opponent, amount) values (me, p_opponent, p_amount) returning coin_duels.id into v_id;
  return v_id;
end $$;

create or replace function public.duel_answer(p_id uuid, p_accept boolean) returns coin_duels
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d coin_duels; a int[]; b int[]; sa int; sb int; v_rounds jsonb := '[]'::jsonb; w uuid; l uuid;
begin
  select * into d from coin_duels where id = p_id for update;
  if not found or d.status <> 'pending' then raise exception 'Duell nicht mehr offen'; end if;
  if me = d.challenger and not p_accept then
    update coin_duels set status = 'cancelled', updated_at = now() where id = p_id returning * into d;
    update profiles set coins = coins + d.amount where id = d.challenger;
    return d;
  end if;
  if me <> d.opponent then raise exception 'Nicht dein Duell'; end if;
  if not p_accept then
    update coin_duels set status = 'declined', updated_at = now() where id = p_id returning * into d;
    update profiles set coins = coins + d.amount where id = d.challenger;
    return d;
  end if;
  perform cas_take(me, d.amount);
  loop -- je 3 Würfel, bei Gleichstand nochmal
    a := (dp_roll(null))[1:3]; b := (dp_roll(null))[1:3];
    sa := a[1] + a[2] + a[3]; sb := b[1] + b[2] + b[3];
    v_rounds := v_rounds || jsonb_build_object('c', to_jsonb(a), 'o', to_jsonb(b));
    exit when sa <> sb;
  end loop;
  w := case when sa > sb then d.challenger else d.opponent end;
  l := case when w = d.challenger then d.opponent else d.challenger end;
  perform cas_pay(w, 'duel', d.amount, d.amount * 2, jsonb_build_object('duel', p_id));
  perform cas_pay(l, 'duel', d.amount, 0, jsonb_build_object('duel', p_id));
  update coin_duels set status = 'done', c_roll = a, o_roll = b, rounds = v_rounds, winner = w, updated_at = now()
    where id = p_id returning * into d;
  return d;
end $$;

-- ───────────── 🐻 Bärenrennen (gemeinsame Rennen für alle) ─────────────
create table if not exists public.bear_races (
  id bigint generated always as identity primary key,
  starts_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'done')),
  weights int[] not null,
  odds numeric[] not null,
  finish int[],
  created_at timestamptz not null default now()
);
create table if not exists public.bear_bets (
  id bigint generated always as identity primary key,
  race_id bigint not null references public.bear_races(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  bear int not null check (bear between 0 and 5),
  amount int not null check (amount > 0),
  payout int,
  created_at timestamptz not null default now()
);
create index if not exists bear_bets_race on public.bear_bets(race_id);
create index if not exists bear_bets_user on public.bear_bets(user_id);
alter table public.bear_races enable row level security;
alter table public.bear_bets enable row level security;
drop policy if exists races_read on public.bear_races;
create policy races_read on public.bear_races for select to authenticated using (true);
drop policy if exists bets_read on public.bear_bets;
create policy bets_read on public.bear_bets for select to authenticated using (true);
revoke all on public.bear_races, public.bear_bets from anon, authenticated;
grant select on public.bear_races, public.bear_bets to authenticated;

create or replace function public.race_new() returns bear_races
language plpgsql security definer set search_path = public as $$
declare w int[]; o numeric[] := '{}'; i int; tot int; r bear_races;
begin
  select array_agg(x order by random()) into w from unnest('{32,22,16,12,10,8}'::int[]) x;
  tot := 0; foreach i in array w loop tot := tot + i; end loop;
  for i in 1..6 loop o := o || (floor(0.99 * tot::numeric / w[i] * 10) / 10); end loop;
  insert into bear_races(starts_at, weights, odds) values (now() + interval '45 seconds', w, o) returning * into r;
  return r;
end $$;

create or replace function public.race_resolve(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r bear_races; fin int[] := '{}'; left_i int[] := '{0,1,2,3,4,5}'; tot int; pick float; acc int; i int; b bear_bets; pay int;
begin
  select * into r from bear_races where id = p_id for update;
  if r.status <> 'open' or now() < r.starts_at then return; end if;
  -- Zieleinlauf gewichtet ziehen
  while array_length(left_i, 1) > 0 loop
    tot := 0; foreach i in array left_i loop tot := tot + r.weights[i + 1]; end loop;
    pick := random() * tot; acc := 0;
    foreach i in array left_i loop
      acc := acc + r.weights[i + 1];
      if pick < acc then fin := fin || i; left_i := array_remove(left_i, i); exit; end if;
    end loop;
  end loop;
  update bear_races set status = 'done', finish = fin where id = p_id;
  for b in select * from bear_bets where race_id = p_id for update loop
    pay := case when b.bear = fin[1] then floor(b.amount * r.odds[b.bear + 1]) else 0 end;
    update bear_bets set payout = pay where id = b.id;
    perform cas_pay(b.user_id, 'bears', b.amount, pay, jsonb_build_object('race', p_id, 'bear', b.bear));
  end loop;
end $$;

create or replace function public.race_current() returns jsonb
language plpgsql security definer set search_path = public as $$
declare r bear_races; last_done bear_races;
begin
  if auth.uid() is null then raise exception 'Nicht eingeloggt'; end if;
  perform pg_advisory_xact_lock(4242);
  for r in select * from bear_races where status = 'open' and starts_at <= now() loop perform race_resolve(r.id); end loop;
  select * into r from bear_races where status = 'open' order by starts_at limit 1;
  if not found then r := race_new(); end if;
  select * into last_done from bear_races where status = 'done' order by id desc limit 1;
  return jsonb_build_object('race', to_jsonb(r), 'serverNow', now(),
    'bets', (select coalesce(jsonb_agg(jsonb_build_object('bear', b.bear, 'amount', b.amount, 'name', p.display_name, 'mine', b.user_id = auth.uid()) order by b.id), '[]'::jsonb)
             from bear_bets b join profiles p on p.id = b.user_id where b.race_id = r.id),
    'last', case when last_done.id is null then null else to_jsonb(last_done) || jsonb_build_object('bets',
      (select coalesce(jsonb_agg(jsonb_build_object('bear', b.bear, 'amount', b.amount, 'payout', b.payout, 'name', p.display_name, 'mine', b.user_id = auth.uid())), '[]'::jsonb)
       from bear_bets b join profiles p on p.id = b.user_id where b.race_id = last_done.id)) end);
end $$;

create or replace function public.race_bet(p_race bigint, p_bear int, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r bear_races; bal int; jp int;
begin
  select * into r from bear_races where id = p_race for update;
  if not found or r.status <> 'open' or now() > r.starts_at - interval '2 seconds' then raise exception 'Wetten geschlossen – nächstes Rennen!'; end if;
  if p_bear not between 0 and 5 then raise exception 'Ungültiger Bär'; end if;
  bal := cas_take(me, p_amount);
  insert into bear_bets(race_id, user_id, bear, amount) values (p_race, me, p_bear, p_amount);
  jp := jackpot_tick(me, p_amount, 'bears');
  return jsonb_build_object('coins', bal + jp, 'jackpot', jp);
end $$;

-- ───────────── Jackpot auch in den bisherigen Spielen ─────────────
create or replace function public.casino_play(p_game text, p_bet int, p_params jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); jp int; bal int; bet int := p_bet; payout int := 0; res jsonb := '{}'::jsonb;
  pick text; d1 int; d2 int; s int; idx int; n int; b jsonb; amt int; typ text; val int; win boolean;
  reels text[];
  -- Glücksrad 2.0: -1 = Bonusrad, -2 = Nochmal drehen
  mults numeric[] := '{0,1.5,0.5,-2,2,0,0.5,1.5,0,-1,0.5,3,0,1.5,0.5,2,0,-2,0.5,1.5,0,0.5,-1,0}';
  bonus int[] := '{2,2,3,2,3,2,10,2,3,2,2,2}'; spins jsonb := '[]'::jsonb; bidx int; m numeric; k int := 0;
  three jsonb := '{"cherry":5,"lemon":8,"bell":15,"star":25,"bear":50,"diamond":100,"seven":250}';
  reds int[] := '{1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36}';
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if p_game = 'roulette' then
    if jsonb_typeof(p_params->'bets') <> 'array' or jsonb_array_length(p_params->'bets') = 0 then raise exception 'Kein Einsatz gesetzt'; end if;
    if jsonb_array_length(p_params->'bets') > 40 then raise exception 'Zu viele Einsätze'; end if;
    bet := 0;
    for b in select * from jsonb_array_elements(p_params->'bets') loop
      amt := (b->>'amount')::int; typ := b->>'type'; val := (b->>'value')::int;
      if amt is null or amt < 1 then raise exception 'Ungültiger Einsatz'; end if;
      if typ = 'number' and (val is null or val not between 0 and 36) then raise exception 'Ungültige Zahl'; end if;
      if typ in ('dozen', 'column') and (val is null or val not between 1 and 3) then raise exception 'Ungültiges Feld'; end if;
      if typ not in ('number', 'red', 'black', 'even', 'odd', 'low', 'high', 'dozen', 'column') then raise exception 'Ungültige Wette'; end if;
      bet := bet + amt;
    end loop;
  end if;
  if bet is null or bet < 1 then raise exception 'Mindesteinsatz 1 Coin'; end if;
  if bet > 10000 then raise exception 'Höchsteinsatz 10.000 Coins'; end if;
  select coins into bal from profiles where id = me for update;
  if bal < bet then raise exception 'Nicht genug Coins'; end if;

  case p_game
    when 'coinflip' then
      pick := p_params->>'pick';
      if pick not in ('kopf', 'zahl') then raise exception 'Kopf oder Zahl?'; end if;
      res := jsonb_build_object('side', case when random() < 0.5 then 'kopf' else 'zahl' end);
      if res->>'side' = pick then payout := floor(bet * 1.95); end if;
    when 'overunder' then
      pick := p_params->>'pick';
      if pick not in ('under', 'seven', 'over') then raise exception 'Unter, 7 oder Über?'; end if;
      d1 := 1 + floor(random() * 6)::int; d2 := 1 + floor(random() * 6)::int; s := d1 + d2;
      res := jsonb_build_object('dice', jsonb_build_array(d1, d2), 'sum', s);
      payout := case when pick = 'under' and s < 7 then floor(bet * 2.2) when pick = 'over' and s > 7 then floor(bet * 2.2)
                     when pick = 'seven' and s = 7 then floor(bet * 5.5) else 0 end;
    when 'wheel' then
      loop
        k := k + 1;
        idx := floor(random() * array_length(mults, 1))::int;
        spins := spins || to_jsonb(idx);
        exit when mults[idx + 1] <> -2 or k >= 6;
      end loop;
      m := mults[idx + 1];
      if m = -2 then m := 1; end if; -- nach 6× Nochmal: Einsatz zurück
      if m = -1 then
        bidx := floor(random() * array_length(bonus, 1))::int;
        m := bonus[bidx + 1];
        res := jsonb_build_object('bonus', bidx);
      end if;
      res := res || jsonb_build_object('spins', spins, 'segment', idx, 'mult', m);
      payout := floor(bet * m);
    when 'slots' then
      reels := array[slot_symbol(), slot_symbol(), slot_symbol()];
      res := jsonb_build_object('reels', to_jsonb(reels));
      if reels[1] = reels[2] and reels[2] = reels[3] then
        payout := bet * (three->>reels[1])::int;
      elsif (select count(*) from unnest(reels) r where r = 'cherry') = 2 then
        payout := bet * 2;
      elsif reels[1] = reels[2] or reels[2] = reels[3] or reels[1] = reels[3] then
        payout := floor(bet * 0.5);
      end if;
    when 'roulette' then
      n := floor(random() * 37)::int;
      res := jsonb_build_object('number', n, 'color', case when n = 0 then 'green' when n = any(reds) then 'red' else 'black' end);
      for b in select * from jsonb_array_elements(p_params->'bets') loop
        amt := (b->>'amount')::int; typ := b->>'type'; val := (b->>'value')::int;
        win := case typ
          when 'number' then n = val
          when 'red' then n = any(reds)
          when 'black' then n > 0 and not (n = any(reds))
          when 'even' then n > 0 and n % 2 = 0
          when 'odd' then n % 2 = 1
          when 'low' then n between 1 and 18
          when 'high' then n between 19 and 36
          when 'dozen' then n between (val - 1) * 12 + 1 and val * 12
          when 'column' then n > 0 and (n - 1) % 3 = val - 1
          else false end;
        if win then
          payout := payout + amt * case when typ = 'number' then 36 when typ in ('dozen', 'column') then 3 else 2 end;
        end if;
      end loop;
    else
      raise exception 'Unbekanntes Spiel';
  end case;

  update profiles set coins = coins - bet + payout where id = me returning coins into bal;
  insert into coin_log(user_id, amount, reason, meta) values (me, payout - bet, 'casino:' || p_game, res || jsonb_build_object('bet', bet));
  jp := jackpot_tick(me, bet, p_game);
  return res || jsonb_build_object('bet', bet, 'payout', payout, 'coins', bal + jp, 'jackpot', jp);
end $$;

create or replace function public.casino_deluxe(p_line_bet int, p_lines int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; bet int; res jsonb; payout int; jp int;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  if p_lines is null or p_lines not in (1, 3, 5, 10) then raise exception 'Linien: 1, 3, 5 oder 10'; end if;
  if p_line_bet is null or p_line_bet < 1 then raise exception 'Mindesteinsatz 1 Coin pro Linie'; end if;
  bet := p_line_bet * p_lines;
  if bet > 10000 then raise exception 'Höchsteinsatz 10.000 Coins'; end if;
  select coins into bal from profiles where id = me for update;
  if bal < bet then raise exception 'Nicht genug Coins'; end if;
  res := deluxe_spin(p_line_bet, p_lines);
  payout := (res->>'payout')::int;
  update profiles set coins = coins - bet + payout where id = me returning coins into bal;
  insert into coin_log(user_id, amount, reason, meta) values (me, payout - bet, 'casino:deluxe',
    jsonb_build_object('bet', bet, 'freeSpins', jsonb_array_length(res->'free'), 'lines', p_lines));
  jp := jackpot_tick(me, bet, 'deluxe');
  return res || jsonb_build_object('bet', bet, 'coins', bal + jp, 'jackpot', jp);
end $$;

-- ───────────── Rechte & Realtime ─────────────
do $$ declare f text; begin
  foreach f in array array['cas_take(uuid,int)','cas_pay(uuid,text,int,int,jsonb)','jackpot_tick(uuid,int,text)',
    'crash_mult(float)','crash_resolve(casino_sessions,boolean)','mines_mult(int,int)','mines_view(casino_sessions,boolean)',
    'hilo_view(casino_sessions)','bj_val(jsonb)','bj_view(casino_sessions)','bj_draw(jsonb)','bj_settle(uuid)','bj_next(uuid)',
    'dp_rank(int[])','dp_roll(int[])','dp_dealer()','race_new()','race_resolve(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['crash_start(int,numeric)','crash_check(uuid,boolean)','mines_start(int,int)','mines_reveal(uuid,int)',
    'mines_cashout(uuid)','plinko_play(int,text)','hilo_start(int)','hilo_guess(uuid,text)','hilo_cashout(uuid)',
    'bj_start(int)','bj_action(uuid,text)','dp_start(int)','dp_finish(uuid,boolean[])','scratch_play(int)',
    'duel_challenge(uuid,int)','duel_answer(uuid,boolean)','race_current()','race_bet(bigint,int,int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.casino_jackpot; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.jackpot_wins; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.coin_duels; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.bear_races; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.bear_bets; exception when duplicate_object then null; end;
  end if;
end $$;
