-- Goldener Bär Deluxe (4×3, 10 Linien, Joker/Scatter, Freispiele mit Expanding-Symbol) + Casino-Statistik

create or replace function public.deluxe_symbol() returns text
language plpgsql volatile set search_path = public as $$
declare r float := random() * 100;
begin
  return case when r < 19 then '10' when r < 36 then 'J' when r < 52 then 'Q' when r < 65 then 'K' when r < 76 then 'A'
              when r < 83 then 'wurst' when r < 89 then 'ball' when r < 93.5 then 'crown' when r < 96.5 then 'bear'
              else 'gold' end;
end $$;

-- Auszahlung je Linieneinsatz für 2/3/4 gleiche (2 nur bei Premium)
create or replace function public.deluxe_pay(sym text, n int) returns int
language sql immutable set search_path = public as $$
  select coalesce((('{
    "10":{"3":8,"4":30}, "J":{"3":8,"4":30}, "Q":{"3":10,"4":40}, "K":{"3":12,"4":60}, "A":{"3":15,"4":80},
    "wurst":{"3":25,"4":120}, "ball":{"3":35,"4":175}, "crown":{"2":4,"3":60,"4":400},
    "bear":{"2":8,"3":120,"4":1000}, "gold":{"3":50,"4":500}
  }'::jsonb) -> sym ->> n::text)::int, 0)
$$;

create or replace function public.deluxe_lines() returns int[][]
language sql immutable as $$
  select array[[1,1,1,1],[0,0,0,0],[2,2,2,2],[0,1,1,0],[2,1,1,2],[0,0,1,2],[2,2,1,0],[1,0,0,1],[1,2,2,1],[0,1,0,1]]
$$;

-- Wertet ein Raster (4 Walzen × 3 Reihen, grid[col][row]) aus
create or replace function public.deluxe_eval(grid text[][], p_lines int, p_line_bet int, special text default null)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  lines int[][] := deluxe_lines(); l int; c int; s text; base text; cnt int; gcnt int; pay int; gpay int;
  wins jsonb := '[]'::jsonb; total int := 0; scat int := 0; r int; exp_cols int[] := '{}'; ecnt int; epay int := 0;
begin
  for c in 1..4 loop for r in 1..3 loop if grid[c][r] = 'gold' then scat := scat + 1; end if; end loop; end loop;
  -- Expanding-Symbol (nur Freispiele): Walzen mit Sondersymbol werden komplett gefüllt
  if special is not null then
    for c in 1..4 loop
      if grid[c][1] = special or grid[c][2] = special or grid[c][3] = special then exp_cols := exp_cols || c; end if;
    end loop;
    ecnt := coalesce(array_length(exp_cols, 1), 0);
    if deluxe_pay(special, ecnt) > 0 then
      epay := deluxe_pay(special, ecnt) * p_line_bet * p_lines;
    else
      exp_cols := '{}';
    end if;
  end if;
  for l in 1..p_lines loop
    base := null; cnt := 0; gcnt := 0;
    for c in 1..4 loop
      s := grid[c][lines[l][c] + 1];
      if s = 'gold' and gcnt = cnt then gcnt := gcnt + 1; end if;
      if base is null and s <> 'gold' then base := s; end if;
      if s = 'gold' or s = base then cnt := cnt + 1; else exit; end if;
    end loop;
    if base is null then base := 'gold'; end if;
    pay := deluxe_pay(base, cnt);
    gpay := deluxe_pay('gold', gcnt);
    if gpay > pay then pay := gpay; base := 'gold'; cnt := gcnt; end if;
    -- Sondersymbol zahlt im Freispiel über die Expansion statt über die Linie
    if special is not null and base = special and epay > 0 then pay := 0; end if;
    if pay > 0 then
      wins := wins || jsonb_build_object('line', l, 'sym', base, 'count', cnt, 'pay', pay * p_line_bet);
      total := total + pay * p_line_bet;
    end if;
  end loop;
  return jsonb_build_object('wins', wins, 'scatter', scat, 'linePay', total, 'expanded', to_jsonb(exp_cols), 'expandPay', epay);
end $$;

create or replace function public.deluxe_grid() returns text[][]
language plpgsql volatile set search_path = public as $$
declare g text[][] := array_fill(''::text, array[4, 3]); c int; r int;
begin
  for c in 1..4 loop for r in 1..3 loop g[c][r] := deluxe_symbol(); end loop; end loop;
  return g;
end $$;

-- Kompletter Dreh inkl. aller Freispiele (Kernlogik ohne Kontostand – auch für Simulation)
create or replace function public.deluxe_spin(p_line_bet int, p_lines int) returns jsonb
language plpgsql volatile set search_path = public as $$
declare
  g text[][]; ev jsonb; base_pay int; scat_pay int; free_left int := 0; free jsonb := '[]'::jsonb; special text;
  fpay int := 0; total int; tb int := p_line_bet * p_lines; n int := 0;
  specials text[] := '{10,J,Q,K,A,wurst,ball,crown,bear}';
begin
  g := deluxe_grid();
  ev := deluxe_eval(g, p_lines, p_line_bet);
  scat_pay := case when (ev->>'scatter')::int >= 5 then tb * 50 when (ev->>'scatter')::int = 4 then tb * 10
                   when (ev->>'scatter')::int = 3 then tb * 2 else 0 end;
  base_pay := (ev->>'linePay')::int + scat_pay;
  if (ev->>'scatter')::int >= 3 then
    free_left := 10;
    special := specials[1 + floor(random() * array_length(specials, 1))::int];
  end if;
  while free_left > 0 and n < 40 loop
    declare fg text[][] := deluxe_grid(); fe jsonb; fs int; fsp int;
    begin
      fe := deluxe_eval(fg, p_lines, p_line_bet, special);
      fs := (fe->>'scatter')::int;
      fsp := case when fs >= 5 then tb * 50 when fs = 4 then tb * 10 when fs = 3 then tb * 2 else 0 end;
      if fs >= 3 then free_left := free_left + 10; end if;
      free := free || jsonb_build_object('grid', to_jsonb(fg), 'wins', fe->'wins', 'expanded', fe->'expanded',
        'pay', (fe->>'linePay')::int + (fe->>'expandPay')::int + fsp, 'retrigger', fs >= 3);
      fpay := fpay + (fe->>'linePay')::int + (fe->>'expandPay')::int + fsp;
      free_left := free_left - 1; n := n + 1;
    end;
  end loop;
  total := base_pay + fpay;
  return jsonb_build_object('grid', to_jsonb(g), 'wins', ev->'wins', 'scatter', (ev->>'scatter')::int, 'scatterPay', scat_pay,
    'basePay', base_pay, 'special', special, 'free', free, 'freePay', fpay, 'payout', total, 'lines', p_lines, 'lineBet', p_line_bet);
end $$;

create or replace function public.casino_deluxe(p_line_bet int, p_lines int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; bet int; res jsonb; payout int;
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
  return res || jsonb_build_object('bet', bet, 'coins', bal);
end $$;

-- ───────────── Casino-Statistik ─────────────
create or replace function public.casino_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); res jsonb;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  with c as (
    select id, created_at, substr(reason, 8) game, amount, coalesce((meta->>'bet')::int, 0) bet,
           amount + coalesce((meta->>'bet')::int, 0) payout, meta
    from coin_log where user_id = me and reason like 'casino:%'
  ), cum as (
    select *, sum(amount) over (order by id) run, row_number() over (order by id) n from c
  ), streaks as (
    select win, count(*) len from (
      select win, n - row_number() over (partition by win order by n) grp from (select n, amount > 0 win from cum) a
    ) b group by win, grp
  ), peak as (
    select run, created_at, n from cum order by run desc, n limit 1
  ), days as (
    select (created_at at time zone 'Europe/Berlin')::date d, sum(amount) net, count(*) plays from c group by 1
  ), src as (
    select case when reason like 'casino:%' then 'casino' when reason in ('game', 'forfeit_win') then 'games'
                when reason = 'shop' then 'shop' else reason end k, sum(amount) s
    from coin_log where user_id = me group by 1
  )
  select jsonb_build_object(
    'plays', (select count(*) from c),
    'wagered', (select coalesce(sum(bet), 0) from c),
    'paidOut', (select coalesce(sum(payout), 0) from c),
    'net', (select coalesce(sum(amount), 0) from c),
    'wins', (select count(*) from c where amount > 0),
    'avgBet', (select round(avg(bet)) from c),
    'biggestWin', (select jsonb_build_object('game', game, 'payout', payout, 'bet', bet, 'at', created_at)
                   from c where amount > 0 order by amount desc limit 1),
    'biggestLoss', (select jsonb_build_object('game', game, 'bet', bet, 'at', created_at) from c order by amount limit 1),
    'games', (select coalesce(jsonb_object_agg(game, x), '{}'::jsonb) from (
        select game, jsonb_build_object('plays', count(*), 'wagered', sum(bet), 'paidOut', sum(payout), 'net', sum(amount),
          'wins', count(*) filter (where amount > 0), 'best', max(payout)) x from c group by game) g),
    'peak', (select jsonb_build_object('net', run, 'at', created_at, 'n', n) from peak),
    'timeline', (select coalesce(jsonb_agg(jsonb_build_array(n, run) order by n), '[]'::jsonb) from (
        select n, run from cum where n % greatest(1, (select count(*) from c) / 150) = 0 or n = (select count(*) from c)) t),
    'longestWin', (select coalesce(max(len), 0) from streaks where win),
    'longestLoss', (select coalesce(max(len), 0) from streaks where not win),
    'bestDay', (select jsonb_build_object('day', d, 'net', net) from days order by net desc limit 1),
    'worstDay', (select jsonb_build_object('day', d, 'net', net) from days order by net limit 1),
    'freeSpins', (select coalesce(sum((meta->>'freeSpins')::int), 0) from c where game = 'deluxe'),
    'bonusRounds', (select count(*) from c where game = 'deluxe' and (meta->>'freeSpins')::int > 0),
    'luckyNumber', (select jsonb_build_object('n', num, 'hits', hits) from (
                    select (meta->>'number')::int num, count(*) hits from c where game = 'roulette'
                    group by 1 order by 2 desc limit 1) ln),
    'jackpots', (select count(*) from c where game = 'slots' and meta->'reels' = '["seven","seven","seven"]'::jsonb),
    'sources', (select coalesce(jsonb_object_agg(k, s), '{}'::jsonb) from src)
  ) into res;
  return res;
end $$;

revoke all on function public.deluxe_symbol(), public.deluxe_grid(), public.deluxe_spin(int, int),
  public.deluxe_eval(text[][], int, int, text) from public, anon, authenticated;
revoke all on function public.casino_deluxe(int, int), public.casino_stats() from public, anon;
grant execute on function public.casino_deluxe(int, int), public.casino_stats() to authenticated;
