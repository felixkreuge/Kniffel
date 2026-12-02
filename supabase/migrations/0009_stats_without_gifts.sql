-- Casino-Statistik: Admin-Geschenke nicht als Einnahme zeigen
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
    from coin_log where user_id = me and reason <> 'admin' group by 1 -- Admin-Geschenke zählen nicht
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
