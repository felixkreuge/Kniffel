-- Coins, Level, Shop & Casino – alles serverseitig, damit niemand Coins faken kann

alter table public.profiles add column if not exists coins int not null default 500;
alter table public.profiles add column if not exists xp int not null default 0;
alter table public.profiles add column if not exists background text not null default 'hertha';
alter table public.profiles add column if not exists last_daily date;
do $$ begin
  alter table public.profiles add constraint profiles_coins_nonneg check (coins >= 0);
exception when duplicate_object then null; end $$;
alter table public.game_players add column if not exists reward jsonb;

create table if not exists public.shop_items (
  id text primary key,
  kind text not null check (kind in ('cup', 'dice', 'bg', 'feature')),
  name text not null,
  price int not null default 0,
  min_level int not null default 1,
  sort int not null default 0
);

insert into public.shop_items(id, kind, name, price, min_level, sort) values
  ('cup:hertha', 'cup', 'Ostkurve', 0, 1, 1),
  ('cup:leder', 'cup', 'Kneipe', 0, 1, 2),
  ('cup:holz', 'cup', 'Eiche', 400, 1, 3),
  ('cup:neon', 'cup', 'Neon Nights', 600, 2, 4),
  ('cup:carbon', 'cup', 'Carbon', 900, 3, 5),
  ('cup:eis', 'cup', 'Eisbecher', 1200, 4, 6),
  ('cup:galaxy', 'cup', 'Galaxie', 2000, 6, 7),
  ('cup:gold', 'cup', 'Pokal', 3500, 8, 8),
  ('cup:diamant', 'cup', 'Diamant', 8000, 12, 9),
  ('dice:hertha', 'dice', 'Blau-Weiß', 0, 1, 1),
  ('dice:classic', 'dice', 'Klassik', 0, 1, 2),
  ('dice:ruby', 'dice', 'Rubin', 300, 1, 3),
  ('dice:neon', 'dice', 'Neon', 500, 2, 4),
  ('dice:ice', 'dice', 'Eis', 700, 2, 5),
  ('dice:carbon', 'dice', 'Carbon', 900, 3, 6),
  ('dice:toxic', 'dice', 'Toxic', 1200, 4, 7),
  ('dice:galaxy', 'dice', 'Galaxie', 2000, 6, 8),
  ('dice:chrome', 'dice', 'Chrom', 2500, 7, 9),
  ('dice:gold', 'dice', 'Gold', 4000, 9, 10),
  ('dice:diamond', 'dice', 'Diamant', 8000, 12, 11),
  ('bg:hertha', 'bg', 'Blau-Weiß', 0, 1, 1),
  ('bg:night', 'bg', 'Flutlicht', 400, 1, 2),
  ('bg:sunset', 'bg', 'Spree-Sunset', 800, 2, 3),
  ('bg:neon', 'bg', 'Neon-Grid', 1200, 3, 4),
  ('bg:forest', 'bg', 'Grunewald', 1500, 4, 5),
  ('bg:galaxy', 'bg', 'Galaxie', 2500, 6, 6),
  ('bg:gold', 'bg', 'Goldrausch', 5000, 10, 7),
  ('feature:designer', 'feature', 'Würfel-Designer', 3000, 5, 1)
on conflict (id) do update set kind = excluded.kind, name = excluded.name, price = excluded.price,
  min_level = excluded.min_level, sort = excluded.sort;

create table if not exists public.inventory (
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id text not null references public.shop_items(id) on delete cascade,
  bought_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

create table if not exists public.coin_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount int not null,
  reason text not null,
  meta jsonb,
  created_at timestamptz not null default now()
);
create index if not exists coin_log_user on public.coin_log(user_id, created_at desc);
create index if not exists inventory_item on public.inventory(item_id);

-- ───────────── Level ─────────────
-- Level l braucht insgesamt 100·l·(l−1) XP  (L2: 200, L3: 600, L4: 1200, …)
create or replace function public.level_for(p_xp int) returns int
language sql immutable set search_path = public as $$
  select greatest(1, floor((1 + sqrt(1 + greatest(p_xp, 0) / 25.0)) / 2)::int)
$$;

create or replace function public.owns(p_user uuid, p_item text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shop_items where id = p_item and price = 0)
      or exists (select 1 from inventory where user_id = p_user and item_id = p_item)
$$;

-- Coins + XP gutschreiben, Level-Up-Bonus automatisch (100 Coins × neues Level)
create or replace function public.grant_reward(p_user uuid, p_coins int, p_xp int, p_reason text, p_meta jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare old_xp int; old_lvl int; new_lvl int; lvl_bonus int := 0; l int; bal int;
begin
  select xp into old_xp from profiles where id = p_user for update;
  old_lvl := level_for(old_xp);
  new_lvl := level_for(old_xp + greatest(p_xp, 0));
  for l in (old_lvl + 1)..new_lvl loop lvl_bonus := lvl_bonus + 100 * l; end loop;
  update profiles set xp = xp + greatest(p_xp, 0), coins = coins + greatest(p_coins, 0) + lvl_bonus
    where id = p_user returning coins into bal;
  if p_coins > 0 then insert into coin_log(user_id, amount, reason, meta) values (p_user, p_coins, p_reason, p_meta); end if;
  if lvl_bonus > 0 then insert into coin_log(user_id, amount, reason, meta) values (p_user, lvl_bonus, 'levelup', jsonb_build_object('level', new_lvl)); end if;
  return jsonb_build_object('coins', p_coins, 'xp', greatest(p_xp, 0), 'levelUp', case when new_lvl > old_lvl then new_lvl end,
    'levelBonus', lvl_bonus, 'balance', bal);
end $$;

-- Belohnung am Spielende
create or replace function public.award_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare gr games; p record; c int; x int; kn int;
begin
  select * into gr from games where id = p_game;
  for p in select * from game_players where game_id = p_game and reward is null loop
    kn := case when (p.scores->>'kniffel')::int = 50 then 1 else 0 end + p.kniffel_bonus / 100;
    if gr.mode = 'solo' then
      c := p.total / 10 + kn * 20;
      x := p.total / 2;
    else
      c := 25 + p.total / 10 + kn * 20 + case when gr.winner = p.user_id then 50 when gr.winner is null then 20 else 0 end;
      x := p.total + case when gr.winner = p.user_id then 150 else 50 end;
    end if;
    update game_players set reward = grant_reward(p.user_id, c, x, 'game',
      jsonb_build_object('game', p_game, 'total', p.total, 'kniffel', kn, 'win', gr.winner = p.user_id))
      where game_id = p_game and user_id = p.user_id;
  end loop;
end $$;

-- score_category: am Ende Belohnung verteilen
create or replace function public.score_category(p_game uuid, p_cat text) returns games
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; isk boolean; jk boolean; pts int; bon int;
        ns jsonb; nxt uuid; open_left int; top_uid uuid; top_total int; second_total int;
begin
  select * into gr from games where id = p_game for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  if gr.current_player is distinct from me then raise exception 'Du bist nicht dran'; end if;
  if gr.roll_no < 1 then raise exception 'Erst würfeln'; end if;
  if not (p_cat = any(kniffel_categories())) then raise exception 'Unbekannte Kategorie'; end if;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if pr.scores ? p_cat then raise exception 'Feld schon belegt'; end if;

  isk := gr.dice[1] = all(gr.dice) and gr.dice[1] between 1 and 6;
  jk := coalesce((gr.rules->>'joker')::boolean, true) and isk and pr.scores ? 'kniffel';
  pts := kniffel_score(gr.dice, p_cat, jk);
  bon := case when coalesce((gr.rules->>'extraBonus')::boolean, true) and isk
              and (pr.scores->>'kniffel')::int = 50 then 100 else 0 end;
  ns := pr.scores || jsonb_build_object(p_cat, pts);
  update game_players set scores = ns, kniffel_bonus = kniffel_bonus + bon,
    total = kniffel_total(ns, kniffel_bonus + bon) where game_id = p_game and user_id = me;

  select coalesce(sum(13 - (select count(*) from jsonb_object_keys(scores))), 0) into open_left
    from game_players where game_id = p_game;

  if open_left = 0 then
    select user_id, total into top_uid, top_total from game_players where game_id = p_game order by total desc limit 1;
    select total into second_total from game_players where game_id = p_game order by total desc offset 1 limit 1;
    update games set status = 'finished', finished_at = now(), updated_at = now(), current_player = null,
      roll_no = 0, held = '{f,f,f,f,f}',
      winner = case when second_total is not null and second_total = top_total then null else top_uid end,
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game;
    perform award_game(p_game);
    select * into gr from games where id = p_game;
  else
    select user_id into nxt from game_players where game_id = p_game and user_id <> me limit 1;
    update games set current_player = coalesce(nxt, me), roll_no = 0, held = '{f,f,f,f,f}', updated_at = now(),
      round = (select min((select count(*) from jsonb_object_keys(scores)))::int + 1 from game_players where game_id = p_game),
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game returning * into gr;
  end if;
  return gr;
end $$;

-- Aufgeben: Gewinner bekommt etwas, aber erst ab Runde 6 (kein Coin-Farming)
create or replace function public.forfeit_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; other uuid;
begin
  select * into gr from games where id = p_game for update;
  if not found or not exists (select 1 from game_players where game_id = p_game and user_id = me) then
    raise exception 'Spiel nicht gefunden';
  end if;
  if gr.status in ('finished', 'aborted') then return; end if;
  select user_id into other from game_players where game_id = p_game and user_id <> me limit 1;
  if gr.status = 'waiting' or gr.mode = 'solo' or other is null then
    update games set status = 'aborted', updated_at = now(), finished_at = now() where id = p_game;
  else
    update games set status = 'finished', winner = other, current_player = null, updated_at = now(), finished_at = now(),
      last_move = jsonb_build_object('type', 'forfeit', 'by', me) where id = p_game;
    if gr.round >= 6 then
      update game_players set reward = grant_reward(other, 40, 80, 'forfeit_win', jsonb_build_object('game', p_game))
        where game_id = p_game and user_id = other;
    else
      update game_players set reward = jsonb_build_object('coins', 0, 'xp', 0, 'note', 'zu früh aufgegeben')
        where game_id = p_game and user_id = other;
    end if;
    update game_players set reward = jsonb_build_object('coins', 0, 'xp', 0) where game_id = p_game and user_id = me;
  end if;
end $$;

-- ───────────── Shop ─────────────
create or replace function public.buy_item(p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); it shop_items; pr profiles;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select * into it from shop_items where id = p_item;
  if not found then raise exception 'Gibt es nicht'; end if;
  select * into pr from profiles where id = me for update;
  if owns(me, p_item) then raise exception 'Hast du schon'; end if;
  if level_for(pr.xp) < it.min_level then raise exception 'Erst ab Level %', it.min_level; end if;
  if pr.coins < it.price then raise exception 'Nicht genug Coins'; end if;
  update profiles set coins = coins - it.price where id = me returning * into pr;
  insert into inventory(user_id, item_id) values (me, p_item);
  insert into coin_log(user_id, amount, reason, meta) values (me, -it.price, 'shop', jsonb_build_object('item', p_item));
  return jsonb_build_object('coins', pr.coins, 'item', p_item);
end $$;

-- Ausrüsten nur, was man besitzt (greift bei jedem Profil-Update)
create or replace function public.check_equip() returns trigger
language plpgsql security definer set search_path = public as $$
declare preset text;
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
  return new;
end $$;
drop trigger if exists profiles_check_equip on public.profiles;
create trigger profiles_check_equip before update on public.profiles
  for each row execute function public.check_equip();

-- ───────────── Tagesbonus (Gratis-Glücksrad) ─────────────
create or replace function public.claim_daily() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); today date := (now() at time zone 'Europe/Berlin')::date;
        prizes int[] := '{50,100,75,250,50,150,100,500}'; idx int; r jsonb; last date;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select last_daily into last from profiles where id = me for update;
  if last = today then raise exception 'Heute schon gedreht – morgen wieder!'; end if;
  idx := floor(random() * array_length(prizes, 1))::int;
  update profiles set last_daily = today where id = me;
  r := grant_reward(me, prizes[idx + 1], 25, 'daily', jsonb_build_object('segment', idx));
  return jsonb_build_object('segment', idx, 'amount', prizes[idx + 1], 'coins', r->'balance', 'levelUp', r->'levelUp');
end $$;

-- ───────────── Casino ─────────────
create or replace function public.slot_symbol() returns text
language plpgsql volatile set search_path = public as $$
declare r float := random() * 100;
begin
  return case when r < 30 then 'cherry' when r < 55 then 'lemon' when r < 73 then 'bell' when r < 85 then 'star'
              when r < 93 then 'bear' when r < 98 then 'diamond' else 'seven' end;
end $$;

create or replace function public.casino_play(p_game text, p_bet int, p_params jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); bal int; bet int := p_bet; payout int := 0; res jsonb := '{}'::jsonb;
  pick text; d1 int; d2 int; s int; idx int; n int; b jsonb; amt int; typ text; val int; win boolean;
  reels text[]; mults numeric[] := '{0,1.5,0,2,0.5,0,1.2,0,1.5,0,5,0.5,0,1.2,0,1.5}';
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
      idx := floor(random() * array_length(mults, 1))::int;
      res := jsonb_build_object('segment', idx, 'mult', mults[idx + 1]);
      payout := floor(bet * mults[idx + 1]);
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
  return res || jsonb_build_object('bet', bet, 'payout', payout, 'coins', bal);
end $$;

-- Rangliste
create or replace function public.leaderboard() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'xp')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('id', p.id, 'name', p.display_name, 'xp', p.xp, 'level', level_for(p.xp), 'coins', p.coins,
      'cup', p.cup,
      'wins', (select count(*) from games g where g.winner = p.id and g.mode = 'duel'),
      'games', (select count(*) from game_players gp join games g on g.id = gp.game_id where gp.user_id = p.id and g.status = 'finished')) x
    from profiles p order by p.xp desc limit 50
  ) t
$$;

-- ───────────── Rechte ─────────────
alter table public.shop_items enable row level security;
alter table public.inventory enable row level security;
alter table public.coin_log enable row level security;
drop policy if exists shop_read on public.shop_items;
create policy shop_read on public.shop_items for select to authenticated using (true);
drop policy if exists inv_read on public.inventory;
create policy inv_read on public.inventory for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists coinlog_read on public.coin_log;
create policy coinlog_read on public.coin_log for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.shop_items, public.inventory, public.coin_log from anon, authenticated;
grant select on public.shop_items, public.inventory, public.coin_log to authenticated;
revoke update on public.profiles from authenticated;
grant update (cup, dice, background) on public.profiles to authenticated;

do $$ declare f text; begin
  foreach f in array array['level_for(int)','owns(uuid,text)','grant_reward(uuid,int,int,text,jsonb)','award_game(uuid)',
    'buy_item(text)','check_equip()','claim_daily()','slot_symbol()','casino_play(text,int,jsonb)','leaderboard()',
    'score_category(uuid,text)','forfeit_game(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['level_for(int)','buy_item(text)','claim_daily()','casino_play(text,int,jsonb)','leaderboard()',
    'score_category(uuid,text)','forfeit_game(uuid)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.profiles; exception when duplicate_object then null; end;
  end if;
end $$;
