-- Gegen Bots gibt es jetzt auch Coins. Kniffel gegen Kalle läuft dafür auf dem Server: eine Solo-Partie (mode = 'solo')
-- mit einem Bot am Tisch. So zählt sie in der Statistik wie Solo und niemand kann Würfel oder Punkte fälschen.

create or replace function public.coin_rules() returns jsonb
language sql immutable set search_path = public as $$
  select '{"classic": {"play": 25, "win": 50, "more": 20, "draw": 20, "upper": 15, "full": 50, "kniffel": 50, "kniffel5": 0, "forfeit": 40, "xpPlay": 50, "xpWin": 150, "botPlay": 10, "botWin": 25}, "six": {"play": 50, "win": 100, "more": 40, "draw": 40, "upper": 30, "full": 100, "kniffel": 75, "kniffel5": 25, "forfeit": 80, "xpPlay": 100, "xpWin": 300, "botPlay": 20, "botWin": 50}}'::jsonb $$;

create or replace function public.award_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare gr games; p record; w jsonb; np int; bot boolean; c jsonb; x jsonb; k int;
begin
  select * into gr from games where id = p_game;
  select count(*) into np from game_players where game_id = p_game;
  bot := exists (select 1 from game_players q join profiles f on f.id = q.user_id where q.game_id = p_game and f.is_bot);
  c := coin_rules()->case when gr.rules->>'variant' = 'six' then 'six' else 'classic' end;
  for p in select * from game_players where game_id = p_game and reward is null loop
    if exists (select 1 from profiles where id = p.user_id and is_bot) then
      update game_players set reward = '{"coins":0,"xp":0}' where game_id = p_game and user_id = p.user_id;
      continue;
    end if;
    w := kniffel_reward(gr.rules, p.scores, p.kniffel_bonus, p.total, np, gr.winner is not distinct from p.user_id,
      gr.winner is null and not gr.guest_won, gr.mode = 'solo');
    if bot then -- gegen Kalle: wie Solo, dazu Mitspielen und Sieg zum halben Preis
      x := jsonb_build_array(jsonb_build_object('k', 'play', 'n', c->'botPlay')); k := (c->>'botPlay')::int;
      if gr.winner = p.user_id then x := x || jsonb_build_object('k', 'win', 'n', c->'botWin'); k := k + (c->>'botWin')::int; end if;
      w := w || jsonb_build_object('coins', (w->>'coins')::int + k, 'parts', x || (w->'parts'));
    end if;
    update game_players set reward = grant_reward(p.user_id, (w->>'coins')::int, (w->>'xp')::int, 'game',
      jsonb_build_object('game', p_game, 'total', p.total, 'kniffel', w->'kniffel', 'win', gr.winner = p.user_id) || case when bot then '{"bot":true}'::jsonb else '{}'::jsonb end) || jsonb_build_object('parts', w->'parts')
      where game_id = p_game and user_id = p.user_id;
  end loop;
end $$;

create or replace function public.match_finish(p_id uuid, p_winners uuid[], p_paid boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; p record; n int; w int := coalesce(array_length(p_winners, 1), 0); share int;
begin
  select * into m from matches where id = p_id for update;
  if m.status <> 'playing' then return; end if;
  select count(*) into n from match_players where match_id = p_id;
  update matches set status = 'finished', winners = p_winners, turn = null, deadline = null, finished_at = now(), updated_at = now() where id = p_id;
  share := case when w > 0 then m.pot / w else 0 end;
  perform match_log(p_id, null, 'end', jsonb_build_object('winners', to_jsonb(p_winners), 'paid', p_paid,
    'minutes', round(extract(epoch from now() - coalesce(m.started_at, m.created_at)) / 60.0, 1)));
  for p in select * from match_players where match_id = p_id and reward is null loop
    if p.is_bot then
      update match_players set reward = jsonb_build_object('coins', 0, 'xp', 0) where match_id = p_id and user_id = p.user_id;
    elsif m.vs_bot then -- gegen Bots: halbe Coins und XP. Um Einsatz (Poker) zählt nur der Pott
      update match_players set reward = case when p.forfeited then jsonb_build_object('coins', 0, 'xp', 0)
        else grant_reward(p.user_id, case when m.stake > 0 or not p_paid then 0 when p.user_id = any(p_winners) then 20 else 5 end, case when p.user_id = any(p_winners) and p_paid then 60 else 20 end, 'game',
          jsonb_build_object('match', p_id, 'game', m.game, 'win', p.user_id = any(p_winners), 'bot', true)) end
        where match_id = p_id and user_id = p.user_id;
    elsif p.forfeited then
      update match_players set reward = jsonb_build_object('coins', 0, 'xp', 0) where match_id = p_id and user_id = p.user_id;
    elsif p.user_id = any(p_winners) and not p_paid then
      update match_players set reward = jsonb_build_object('coins', 0, 'xp', 0, 'note', 'zu früh aufgegeben', 'pot', case when w > 0 then m.pot / w else 0 end)
        where match_id = p_id and user_id = p.user_id;
    elsif p.user_id = any(p_winners) then
      update match_players set reward = grant_reward(p.user_id, 40 + 15 * (n - 2), 120, 'game', jsonb_build_object('match', p_id, 'game', m.game, 'win', true))
        || jsonb_build_object('pot', share) where match_id = p_id and user_id = p.user_id;
    else
      update match_players set reward = grant_reward(p.user_id, 10, 40, 'game', jsonb_build_object('match', p_id, 'game', m.game, 'win', false))
        where match_id = p_id and user_id = p.user_id;
    end if;
  end loop;
  if m.pot > 0 and w > 0 then
    update profiles set coins = coins + share where id = any(p_winners);
    insert into coin_log(user_id, amount, reason, meta) select x, share, 'pot', jsonb_build_object('match', p_id) from unnest(p_winners) x;
  elsif m.pot > 0 then -- niemand gewonnen: Einsätze zurück
    update profiles set coins = coins + m.stake where id in (select user_id from match_players where match_id = p_id);
  end if;
  update matches set pot = 0 where id = p_id;
end $$;

-- Neue Partie gegen Kalle, der Mensch fängt an
create or replace function public.kniffel_bot_create(p_rules jsonb default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g uuid; b uuid;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select id into b from profiles where is_bot order by id limit 1;
  insert into games(mode, status, rules, created_by, current_player) values ('solo', 'playing', kniffel_rules(p_rules), me, me) returning id into g;
  insert into game_players(game_id, user_id, seat) values (g, me, 0), (g, b, 1);
  return g;
end $$;

-- 6er: bestes offenes Feld, gemessen daran, was das Feld im Schnitt bringt (wie PAR5 in src/lib/bot.ts)
create or replace function public.kniffel_bot_six(r jsonb, d int[], open text[], out cat text, out val numeric)
language sql immutable set search_path = public as $$
  select c, kniffel_points(r, d, c, false) - coalesce(('{"ones":3,"twos":6.5,"threes":10,"fours":13.5,"fives":17,"sixes":20.5,"twoPairs":24,"threePairs":18,"threeKind":24,"fourKind":17,
    "smallStraight":26,"largeStraight":29,"fullStraight":19,"fullHouse":21,"villa":16,"tower":16,"chance":23,"superChance":48,"under10":10,"over33":10,"kniffel5":15,"kniffel":5}'::jsonb->>c)::numeric, 0) v
  from unnest(open) c order by 2 desc, 1 limit 1 $$;

-- 6er: so viel bringt es im Schnitt, diese Würfel zu halten und den Rest einmal neu zu werfen
create or replace function public.kniffel_bot_try(r jsonb, d int[], open text[], h boolean[], p_n int) returns numeric
language plpgsql set search_path = public as $$
declare x int[]; i int; t int; s numeric := 0;
begin
  for t in 1..p_n loop
    x := d;
    for i in 1..cardinality(d) loop if not h[i] then x[i] := 1 + floor(random() * 6)::int; end if; end loop;
    s := s + (kniffel_bot_six(r, x, open)).val;
  end loop;
  return s / p_n;
end $$;

-- Welche Würfel hält Kalle? Alle = er trägt ein
create or replace function public.kniffel_bot_hold(r jsonb, d int[], scores jsonb) returns boolean[]
language plpgsql set search_path = public as $$
declare open text[] := array(select c from unnest(kniffel_cats(r)) c where not scores ? c); n int := cardinality(d);
  c int[] := array[0,0,0,0,0,0]; v int; best int := 6; run int[]; h boolean[]; cand boolean[]; used int[]; top numeric; s numeric; i int;
  m int; seen text[] := '{}'; vals numeric[] := '{}'; k text;
begin
  foreach v in array d loop c[v] := c[v] + 1; end loop;
  if r->>'variant' = 'six' then
    -- Erst alle Gruppen gleicher Zahlen (und je einen von jeder Zahl, für Straßen) grob durchspielen, dann die besten drei genau
    h := array_fill(true, array[n]); top := (kniffel_bot_six(r, d, open)).val;
    for m in 0..63 loop
      cand := case when m = 63 then array(select row_number() over (partition by e order by o) = 1 from unnest(d) with ordinality q(e, o) order by o)
        else array(select (m >> (e - 1)) & 1 = 1 from unnest(d) with ordinality q(e, o) order by o) end;
      k := cand::text;
      continue when k = any(seen) or true = all(cand); seen := seen || k; vals := vals || kniffel_bot_try(r, d, open, cand, 4);
    end loop;
    for k in select a from unnest(seen, vals) z(a, b) order by b desc limit 3 loop
      s := kniffel_bot_try(r, d, open, k::boolean[], 40);
      if s > top then top := s; h := k::boolean[]; end if;
    end loop;
    return h;
  end if;
  -- 5er: dieselben Regeln wie botHold/botShouldStop in src/lib/bot.ts
  if (5 = any(c) and 'kniffel' = any(open)) or ('largeStraight' = any(open) and kniffel_score(d, 'largeStraight', false) > 0)
    or ('fullHouse' = any(open) and kniffel_score(d, 'fullHouse', false) > 0) then return array_fill(true, array[n]); end if;
  if 'largeStraight' = any(open) or 'smallStraight' = any(open) then
    foreach run slice 1 in array array[[2,3,4,5],[3,4,5,6],[1,2,3,4]] loop
      if d @> run then
        h := '{}'; used := '{}';
        foreach v in array d loop
          h := h || (v = any(run) and not v = any(used)); used := used || v;
        end loop;
        return h;
      end if;
    end loop;
  end if;
  for i in reverse 6..1 loop if c[i] > c[best] then best := i; end if; end loop;
  return array(select case when c[best] = 1 then e >= 5 else e = best end from unnest(d) with ordinality q(e, o) order by o);
end $$;

-- Wohin trägt Kalle ein? (wie botPick)
create or replace function public.kniffel_bot_pick(r jsonb, d int[], scores jsonb) returns text
language plpgsql set search_path = public as $$
declare open text[] := array(select c from unnest(kniffel_cats(r)) c where not scores ? c); res text; p int; jk boolean;
begin
  if r->>'variant' = 'six' then return (kniffel_bot_six(r, d, open)).cat; end if;
  jk := coalesce((r->>'joker')::boolean, true) and d[1] = all(d) and scores ? 'kniffel';
  select c, pts into res, p from (select c, o, kniffel_points(r, d, c, jk) pts from unnest(kniffel_cats(r)) with ordinality q(c, o) where c = any(open)) z
    order by case when o <= 6 then pts + case when pts >= o * 3 then 6 else 0 end when c = 'chance' then pts - 8 else pts end desc, o limit 1;
  if p > 0 then return res; end if;
  return (select c from unnest(array['ones','kniffel','twos','largeStraight','threes','fourKind','smallStraight','fullHouse','threeKind','fours','chance','fives','sixes']) with ordinality q(c, o) where c = any(open) order by o limit 1);
end $$;

-- Ein Schritt von Kalle (ein Wurf oder ein Eintrag). Das Handy fragt im Takt der Würfelanimation nach, der Server bremst zu schnelle Anfragen
create or replace function public.kniffel_bot_step(p_game uuid) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; h boolean[]; caller text;
begin
  select * into gr from games where id = p_game for update;
  if not found or not exists (select 1 from game_players where game_id = p_game and user_id = me) then raise exception 'Nicht dein Spiel'; end if;
  if gr.status <> 'playing' or not exists (select 1 from profiles where id = gr.current_player and is_bot) then return 'idle'; end if;
  if gr.updated_at > clock_timestamp() - make_interval(secs => case when gr.roll_no = 0 then 0.9 else 2.2 end) then return 'wait'; end if;
  select * into pr from game_players where game_id = p_game and user_id = gr.current_player;
  if gr.roll_no between 1 and 2 then h := kniffel_bot_hold(gr.rules, gr.dice, pr.scores); end if;
  caller := match_as(gr.current_player::text);
  if gr.roll_no = 0 or (gr.roll_no < 3 and not true = all(h)) then perform roll_dice(p_game, h);
  else perform score_category(p_game, kniffel_bot_pick(gr.rules, gr.dice, pr.scores)); end if;
  perform match_as(caller);
  return 'acted';
end $$;

revoke all on function public.kniffel_bot_six(jsonb, int[], text[]), public.kniffel_bot_try(jsonb, int[], text[], boolean[], int), public.kniffel_bot_hold(jsonb, int[], jsonb), public.kniffel_bot_pick(jsonb, int[], jsonb),
  public.coin_rules(), public.award_game(uuid), public.match_finish(uuid, uuid[], boolean) from public, anon, authenticated;
revoke all on function public.kniffel_bot_create(jsonb), public.kniffel_bot_step(uuid) from public, anon;
grant execute on function public.kniffel_bot_create(jsonb), public.kniffel_bot_step(uuid) to authenticated;
