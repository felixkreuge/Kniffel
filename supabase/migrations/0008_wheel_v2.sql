-- Glücksrad 2.0: weniger Nieten, ½ zurück, Nochmal-Felder, Bonusrad bis 10×
create or replace function public.casino_play(p_game text, p_bet int, p_params jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); bal int; bet int := p_bet; payout int := 0; res jsonb := '{}'::jsonb;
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
  return res || jsonb_build_object('bet', bet, 'payout', payout, 'coins', bal);
end $$;
