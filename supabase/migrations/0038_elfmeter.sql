-- Elfmeterschießen (Casino): Endlos-Serie gegen den Torwart. Der Server würfelt, ob der Ball drin ist; Richtung und Flug sind nur Show.
-- Spiegel der Regeln: src/pages/casino/elfmeter/rules.json (supabase/tests/run.sh vergleicht)

create or replace function public.penalty_rules() returns jsonb
language sql immutable set search_path = public as $$
  select '{"chance": [0.8, 0.65, 0.45], "rtp": 0.99, "cap": 500, "save": [0.65, 0.55, 0.4], "post": [0.2, 0.2, 0.2]}'::jsonb $$;

create index if not exists coin_log_penalty on public.coin_log(user_id) where reason = 'casino:penalty';

create or replace function public.penalty_view(s casino_sessions) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', s.id, 'bet', s.bet, 'goals', s.state->'goals', 'shots', s.state->'shots', 'mult', s.state->'mult', 'status', s.status,
    'last', s.state->'last', 'worth', case when (s.state->>'goals')::int > 0 then floor(s.bet * (s.state->>'mult')::numeric)::int else 0 end) $$;

-- Offene Serie (nach Verbindungsabbruch geht es weiter) und Rekorde
create or replace function public.penalty_open() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); s casino_sessions; r jsonb;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select * into s from casino_sessions where user_id = me and game = 'penalty' and status = 'open' order by created_at desc limit 1;
  select jsonb_build_object('name', p.display_name, 'goals', x.g) into r from (
    select user_id, max((meta->>'goals')::int) g, min(id) i from coin_log where reason = 'casino:penalty' and not is_test_account(user_id) group by user_id) x
    join profiles p on p.id = x.user_id where x.g > 0 order by x.g desc, x.i limit 1;
  return jsonb_build_object('round', case when s.id is not null then penalty_view(s) end,
    'best', (select coalesce(max((meta->>'goals')::int), 0) from coin_log where user_id = me and reason = 'casino:penalty'), 'top', r);
end $$;

create or replace function public.penalty_cashout(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; pay int; bal int;
begin
  select * into s from casino_sessions where id = p_id and user_id = auth.uid() and game = 'penalty' for update;
  if not found or s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  if (s.state->>'goals')::int = 0 then raise exception 'Erst mal eins reinmachen'; end if;
  pay := floor(s.bet * (s.state->>'mult')::numeric)::int;
  update casino_sessions set status = 'cashed', updated_at = now() where id = s.id returning * into s;
  bal := cas_pay(s.user_id, 'penalty', s.bet, pay, jsonb_build_object('goals', s.state->'goals'));
  return penalty_view(s) || jsonb_build_object('payout', pay, 'coins', bal);
end $$;

create or replace function public.penalty_start(p_bet int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); bal int; s casino_sessions; jp int := 0; back boolean := false;
begin
  perform 1 from profiles where id = me for update;
  for s in select * from casino_sessions where user_id = me and game = 'penalty' and status = 'open' for update loop
    if (s.state->>'goals')::int > 0 then perform penalty_cashout(s.id);
    else update casino_sessions set status = 'refunded' where id = s.id; update profiles set coins = coins + s.bet where id = me; back := true; end if;
  end loop;
  bal := cas_take(me, p_bet);
  insert into casino_sessions(user_id, game, bet, state) values (me, 'penalty', p_bet, '{"goals": 0, "shots": 0, "mult": 1}') returning * into s;
  if not back then jp := jackpot_tick(me, p_bet, 'penalty'); end if;
  return penalty_view(s) || jsonb_build_object('coins', bal + jp, 'jackpot', jp);
end $$;

-- p_shot = Nummer des Schusses (ab 1): kommt derselbe noch mal (Netz weg), gibt es dieselbe Antwort statt eines neuen Wurfs
create or replace function public.penalty_shoot(p_id uuid, p_kind int, p_shot int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; w jsonb := penalty_rules(); n int; g int; u float8 := random(); res text; m numeric; bal int; pay int; done boolean;
begin
  select * into s from casino_sessions where id = p_id and user_id = auth.uid() and game = 'penalty' for update;
  if not found then raise exception 'Runde nicht offen'; end if;
  n := (s.state->>'shots')::int; g := (s.state->>'goals')::int;
  if p_shot = n and n > 0 then
    select coins into bal from profiles where id = s.user_id;
    return penalty_view(s) || jsonb_build_object('payout', case s.status when 'cashed' then floor(s.bet * (s.state->>'mult')::numeric)::int when 'lost' then 0 end, 'coins', bal);
  end if;
  if s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  if p_shot is distinct from n + 1 then raise exception 'Schuss passt nicht zur Runde'; end if;
  if p_kind is null or p_kind not between 0 and 2 then raise exception 'Unbekannter Schuss'; end if;
  m := (s.state->>'mult')::numeric;
  if random() < (w->'chance'->>p_kind)::float8 then
    res := 'goal'; g := g + 1;
    m := round(m / (w->'chance'->>p_kind)::numeric * case when g = 1 then (w->>'rtp')::numeric else 1 end, 6);
  else
    res := case when u < (w->'save'->>p_kind)::float8 then 'save' when u < (w->'save'->>p_kind)::float8 + (w->'post'->>p_kind)::float8 then 'post'
      when random() < 0.5 then 'over' else 'wide' end;
  end if;
  done := res = 'goal' and m >= (w->>'cap')::numeric;
  update casino_sessions set updated_at = now(), status = case when res <> 'goal' then 'lost' when done then 'cashed' else 'open' end,
    state = jsonb_build_object('goals', g, 'shots', n + 1, 'mult', m, 'last', jsonb_build_object('kind', p_kind, 'result', res, 'seed', round(random()::numeric, 4)))
    where id = s.id returning * into s;
  if s.status = 'open' then return penalty_view(s); end if;
  pay := case when done then floor(s.bet * m)::int else 0 end;
  bal := cas_pay(s.user_id, 'penalty', s.bet, pay, jsonb_build_object('goals', g));
  return penalty_view(s) || jsonb_build_object('payout', pay, 'coins', bal);
end $$;

do $$ declare f text; begin
  foreach f in array array['penalty_rules()', 'penalty_view(casino_sessions)'] loop execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;
  foreach f in array array['penalty_open()', 'penalty_start(int)', 'penalty_shoot(uuid,int,int)', 'penalty_cashout(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f); end loop;
end $$;

-- ── Shop: Trikots, Bälle, Torjubel ──
insert into public.shop_items(id, kind, name, price, min_level, sort) values
  ('trikot:heim', 'saal', 'Heimtrikot', 0, 1, 80),
  ('trikot:soelden', 'saal', 'Sölden', 800, 1, 81),
  ('trikot:auswaerts', 'saal', 'Auswärts', 400, 1, 82),
  ('trikot:retro', 'saal', 'Retro', 600, 2, 83),
  ('trikot:flamingo', 'saal', 'Flamingo', 900, 3, 84),
  ('trikot:nacht', 'saal', 'Nachtschicht', 1200, 4, 85),
  ('trikot:kiez', 'saal', 'Kiez-Konfetti', 1500, 5, 86),
  ('trikot:gold', 'saal', 'Goldjunge', 5000, 9, 87),
  ('ball:flutlicht', 'saal', 'Flutlicht', 0, 1, 90),
  ('ball:soelden', 'saal', 'Sölden', 800, 1, 91),
  ('ball:klassiker', 'saal', 'Klassiker', 300, 1, 92),
  ('ball:winter', 'saal', 'Winterball', 400, 1, 93),
  ('ball:strand', 'saal', 'Strandball', 700, 2, 94),
  ('ball:neon', 'saal', 'Neon', 1500, 4, 95),
  ('ball:disco', 'saal', 'Discokugel', 2500, 6, 96),
  ('ball:gold', 'saal', 'Goldener Ball', 4000, 8, 97),
  ('jubel:arme', 'saal', 'Hampelmann', 0, 1, 100),
  ('jubel:soelden', 'saal', 'Après-Ski', 800, 1, 101),
  ('jubel:moonwalk', 'saal', 'Moonwalk', 800, 2, 102),
  ('jubel:kasatschok', 'saal', 'Kasatschok', 1200, 3, 103),
  ('jubel:rad', 'saal', 'Radschlag-Salto', 2000, 5, 104),
  ('jubel:salto', 'saal', 'Rückwärtssalto', 2500, 6, 105)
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
      if k not in ('cards', 'fleet', 'deckel', 'tiles', 'felt', 'ptable', 'deck', 'trikot', 'ball', 'jubel') then raise exception 'Unbekanntes Design'; end if;
      if v is null or not owns(new.id, k || ':' || v) then raise exception 'Design nicht freigeschaltet'; end if;
    end loop;
  end if;
  return new;
end $$;
