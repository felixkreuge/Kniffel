-- Jackpot: startet bei 1.000, die Verluste im Casino füllen ihn, seltener geknackt.
-- Coins fürs Kniffeln: Boni, 6er-Kniffel bringt mehr, Aufschlüsselung in reward.parts

-- ── Jackpot ──
-- Plus je Person und Tag: erst was darüber hinaus verloren geht, ist ein echter Verlust und wandert in den Topf.
-- (Sonst entstünden beim Hin und Her aus Gewinnen und Verlusten Coins aus dem Nichts.)
do $$ begin
  if to_regclass('public.casino_day') is null then -- nur beim ersten Mal: Startgeld 5.000 → 1.000
    update casino_jackpot set pot = greatest(1000, pot - 4000) where id = 1;
  end if;
end $$;
create table if not exists public.casino_day (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  day date not null, plus bigint not null default 0
);
alter table public.casino_day enable row level security;
revoke all on public.casino_day from anon, authenticated;
alter table public.casino_jackpot alter column pot set default 1000;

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
  if lost > 0 then update casino_jackpot set pot = least(2000000000, pot + lost), updated_at = now() where id = 1; end if;
  return null;
end $$;
revoke all on function public.jackpot_feed() from public, anon, authenticated;
-- Erst am Ende der Transaktion, damit der Topf nicht gesperrt bleibt. Coin-Duelle gehen von Kumpel zu Kumpel, nicht ans Casino
drop trigger if exists jackpot_feed on public.coin_log;
create constraint trigger jackpot_feed after insert on public.coin_log deferrable initially deferred
  for each row when (new.reason like 'casino:%' and new.reason <> 'casino:duel' and new.amount <> 0) execute function public.jackpot_feed();

create or replace function public.jackpot_tick(p_user uuid, p_bet int, p_game text) returns int
language plpgsql security definer set search_path = public as $$
declare pot_now int;
begin
  if random() >= p_bet / 300000.0 or is_test_account(p_user) then return 0; end if;
  select pot into pot_now from casino_jackpot where id = 1 for update;
  update casino_jackpot set pot = 1000, updated_at = now() where id = 1;
  update profiles set coins = coins + pot_now where id = p_user;
  insert into coin_log(user_id, amount, reason, meta) values (p_user, pot_now, 'jackpot', jsonb_build_object('game', p_game));
  insert into jackpot_wins(user_id, amount, game) values (p_user, pot_now, p_game);
  return pot_now;
end $$;
revoke all on function public.jackpot_tick(uuid, int, text) from public, anon, authenticated;

create or replace function public.mines_start(p_bet int, p_mines int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; s casino_sessions; jp int := 0; back boolean := false;
begin
  if p_mines is null or p_mines not between 1 and 24 then raise exception '1 bis 24 Minen'; end if;
  -- offene Runde: mit Treffern auszahlen, ohne Treffer Einsatz zurück
  for s in select * from casino_sessions where user_id = me and game = 'mines' and status = 'open' for update loop
    if jsonb_array_length(s.state->'picks') > 0 then perform mines_cashout(s.id);
    else update casino_sessions set status = 'refunded' where id = s.id; update profiles set coins = coins + s.bet where id = me; back := true; end if;
  end loop;
  bal := cas_take(me, p_bet);
  insert into casino_sessions(user_id, game, bet, state) values (me, 'mines', p_bet, jsonb_build_object('m', p_mines, 'picks', '[]'::jsonb,
    'pos', (select jsonb_agg(c) from (select c from generate_series(0, 24) c order by random() limit p_mines) x))) returning * into s;
  if not back then jp := jackpot_tick(me, p_bet, 'mines'); end if; -- erstattete Runde: kein zweiter Jackpot-Versuch
  return mines_view(s, false) || jsonb_build_object('coins', bal + jp, 'jackpot', jp);
end $$;

create or replace function public.hilo_start(p_bet int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; s casino_sessions; c int := 2 + floor(random() * 13)::int; jp int := 0; back boolean := false;
begin
  for s in select * from casino_sessions where user_id = me and game = 'hilo' and status = 'open' for update loop
    if (s.state->>'steps')::int > 0 then perform hilo_cashout(s.id);
    else update casino_sessions set status = 'refunded' where id = s.id; update profiles set coins = coins + s.bet where id = me; back := true; end if;
  end loop;
  bal := cas_take(me, p_bet);
  insert into casino_sessions(user_id, game, bet, state)
    values (me, 'hilo', p_bet, jsonb_build_object('card', c, 'mult', 1, 'steps', 0, 'history', jsonb_build_array(c))) returning * into s;
  if not back then jp := jackpot_tick(me, p_bet, 'hilo'); end if;
  return hilo_view(s) || jsonb_build_object('coins', bal + jp, 'jackpot', jp);
end $$;

-- ── Coins fürs Kniffeln (Spiegel: src/lib/rewards.json) ──
create or replace function public.coin_rules() returns jsonb
language sql immutable set search_path = public as $$
  select '{"classic": {"play": 25, "win": 50, "more": 20, "draw": 20, "upper": 15, "full": 25, "kniffel": 30, "kniffel5": 0, "forfeit": 40, "xpPlay": 50, "xpWin": 150}, "six": {"play": 50, "win": 100, "more": 40, "draw": 40, "upper": 30, "full": 50, "kniffel": 75, "kniffel5": 25, "forfeit": 80, "xpPlay": 100, "xpWin": 300}}'::jsonb $$;

create or replace function public.kniffel_reward(r jsonb, scores jsonb, xtra int, total int, np int, win boolean, draw boolean, solo boolean) returns jsonb
language plpgsql immutable set search_path = public as $$
declare six boolean := r->>'variant' is not distinct from 'six'; w jsonb := coin_rules()->case when six then 'six' else 'classic' end;
  parts jsonb := '[]'; up int; kn int; k5 int; c int;
begin
  if not solo then parts := parts || jsonb_build_object('k', 'play', 'n', w->'play'); end if;
  parts := parts || jsonb_build_object('k', 'points', 'n', total / 10);
  if not solo and win then parts := parts || jsonb_build_object('k', 'win', 'n', (w->>'win')::int + (w->>'more')::int * greatest(0, np - 2));
  elsif not solo and draw then parts := parts || jsonb_build_object('k', 'draw', 'n', w->'draw'); end if;
  kn := case when (scores->>'kniffel')::int > 0 then 1 else 0 end + xtra / greatest(1, kniffel_xpts(r));
  if kn > 0 then parts := parts || jsonb_build_object('k', case when six then 'kniffel6' else 'kniffel' end, 'x', kn, 'n', kn * (w->>'kniffel')::int); end if;
  k5 := case when six and (scores->>'kniffel5')::int > 0 then 1 else 0 end;
  if k5 > 0 then parts := parts || jsonb_build_object('k', 'kniffel5', 'n', w->'kniffel5'); end if;
  select coalesce(sum(value::text::int), 0) into up from jsonb_each(scores) where key in ('ones', 'twos', 'threes', 'fours', 'fives', 'sixes');
  if up >= (case when not six then 63 when r->>'v' in ('2', '3', '4', '5') then 73 else 84 end) then
    parts := parts || jsonb_build_object('k', 'upper', 'n', w->'upper'); end if;
  if not exists (select 1 from unnest(kniffel_cats(r)) k where coalesce((scores->>k)::int, 0) = 0) then
    parts := parts || jsonb_build_object('k', 'full', 'n', w->'full'); end if;
  select sum((x->>'n')::int) into c from jsonb_array_elements(parts) x;
  return jsonb_build_object('coins', c, 'kniffel', kn, 'parts', parts,
    'xp', case when solo then total / 2 else total + (w->>(case when win then 'xpWin' else 'xpPlay' end))::int end);
end $$;
revoke all on function public.coin_rules() from public, anon;
revoke all on function public.kniffel_reward(jsonb, jsonb, int, int, int, boolean, boolean, boolean) from public, anon, authenticated;

create or replace function public.award_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare gr games; p record; w jsonb; np int;
begin
  select * into gr from games where id = p_game;
  select count(*) into np from game_players where game_id = p_game;
  for p in select * from game_players where game_id = p_game and reward is null loop
    w := kniffel_reward(gr.rules, p.scores, p.kniffel_bonus, p.total, np, gr.winner is not distinct from p.user_id,
      gr.winner is null and not gr.guest_won, gr.mode = 'solo');
    update game_players set reward = grant_reward(p.user_id, (w->>'coins')::int, (w->>'xp')::int, 'game',
      jsonb_build_object('game', p_game, 'total', p.total, 'kniffel', w->'kniffel', 'win', gr.winner = p.user_id)) || jsonb_build_object('parts', w->'parts')
      where game_id = p_game and user_id = p.user_id;
  end loop;
end $$;

create or replace function public.forfeit_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; left_n int; last_uid uuid; nxt uuid; progress int; rw jsonb;
begin
  select * into gr from games where id = p_game for update;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if not found or pr.user_id is null then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status in ('finished', 'aborted') then return; end if;
  if gr.mode = 'paper' then raise exception 'Zettel bitte bestätigen oder ablehnen'; end if;
  if gr.status = 'waiting' then
    if gr.created_by = me then
      update games set status = 'aborted', updated_at = now(), finished_at = now() where id = p_game;
    else
      delete from game_players where game_id = p_game and user_id = me;
      update games set updated_at = now() where id = p_game;
    end if;
    return;
  end if;
  if gr.mode = 'solo' then
    update games set status = 'aborted', updated_at = now(), finished_at = now() where id = p_game;
    return;
  end if;
  -- Offene Felder mit 0 füllen, damit das Spiel für die anderen sauber zu Ende geht
  update game_players set forfeited = true, reward = jsonb_build_object('coins', 0, 'xp', 0),
    scores = scores || (select coalesce(jsonb_object_agg(c, 0), '{}'::jsonb) from unnest(kniffel_cats(gr.rules)) c where not (scores ? c))
    where game_id = p_game and user_id = me;
  select count(*) into left_n from game_players where game_id = p_game and not forfeited;
  rw := coin_rules()->case when gr.rules->>'variant' = 'six' then 'six' else 'classic' end;
  if left_n <= 1 then
    select user_id into last_uid from game_players where game_id = p_game and not forfeited limit 1;
    update games set status = 'finished', winner = last_uid, current_player = null, updated_at = now(), finished_at = now(),
      last_move = jsonb_build_object('type', 'forfeit', 'by', me) where id = p_game;
    if last_uid is not null then
      select count(*) into progress from game_players p, jsonb_object_keys(p.scores) where p.game_id = p_game and p.user_id = last_uid;
      if (case when gr.mode = 'async' then progress + 1 else gr.round end) >= cardinality(kniffel_cats(gr.rules)) / 2 then
        update game_players set reward = grant_reward(last_uid, (rw->>'forfeit')::int, 2 * (rw->>'forfeit')::int, 'forfeit_win', jsonb_build_object('game', p_game))
          || jsonb_build_object('parts', jsonb_build_array(jsonb_build_object('k', 'forfeit', 'n', rw->'forfeit')))
          where game_id = p_game and user_id = last_uid;
      else
        update game_players set reward = jsonb_build_object('coins', 0, 'xp', 0, 'note', 'zu früh aufgegeben')
          where game_id = p_game and user_id = last_uid;
      end if;
    end if;
    return;
  end if;
  -- Gruppe läuft weiter
  if gr.mode <> 'async' and gr.current_player = me then
    select user_id into nxt from game_players where game_id = p_game and not forfeited
      order by case when seat > pr.seat then seat else seat + 100 end limit 1;
    update games set current_player = nxt, roll_no = 0, held = array_fill(false, array[kniffel_dice(gr.rules)]) where id = p_game;
  end if;
  update games set updated_at = now(), last_move = jsonb_build_object('type', 'forfeit', 'by', me) where id = p_game;
  -- Alle Verbliebenen schon fertig (unabhängig)? Dann auswerten
  if not exists (select 1 from game_players where game_id = p_game and not forfeited
                 and (select count(*) from jsonb_object_keys(scores)) < cardinality(kniffel_cats(gr.rules))) then
    update games set status = 'finished', finished_at = now(), current_player = null,
      winner = (select case when count(*) filter (where total = mx) > 1 then null else (array_agg(user_id order by total desc))[1] end
                from (select user_id, total, max(total) over () mx from game_players where game_id = p_game and not forfeited) t)
      where id = p_game;
    perform award_game(p_game);
  end if;
end $$;
