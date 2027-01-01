-- Weiterer Kniffel: klassisch +50 statt +100. 6er-Kniffel: auf Wunsch +75 für jeden weiteren 6er-Kniffel (5 Gleiche geben nie etwas extra).
-- rules.xb = Punkte pro weiterem Kniffel. Fehlt xb, ist es eine Partie von vor dem 01.01.2027: dort gelten weiter +100.

-- Punkte pro weiterem Kniffel (0 = aus)
create or replace function public.kniffel_xpts(r jsonb) returns int
language sql immutable set search_path = public as $$
  select case when not coalesce((r->>'extraBonus')::boolean, r->>'variant' is distinct from 'six') then 0 else coalesce((r->>'xb')::int, 100) end $$;
-- Was im Kniffel-Feld stehen muss, damit es weitere gibt
create or replace function public.kniffel_xbase(r jsonb) returns int
language sql immutable set search_path = public as $$ select case when r->>'variant' = 'six' then 75 else 50 end $$;
revoke all on function public.kniffel_xpts(jsonb), public.kniffel_xbase(jsonb) from public, anon, authenticated;

-- Regeln für neue Partien. Ohne xb (alte App, angefangener Zettel auf dem Handy) bleibt es bei den alten +100
create or replace function public.kniffel_rules(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when p->>'variant' = 'six' then '{"variant":"six","extraBonus":false,"joker":false}'::jsonb
      || case when p->>'v' in ('2', '3', '4') then jsonb_build_object('v', (p->>'v')::int) else '{}'::jsonb end
      || case when p->>'v' = '4' and coalesce((p->>'extraBonus')::boolean, false) then '{"extraBonus":true,"xb":75}'::jsonb else '{}'::jsonb end
    else jsonb_build_object(
      'extraBonus', coalesce((p->>'extraBonus')::boolean, true),
      'joker', coalesce((p->>'joker')::boolean, true))
      || case when p is null or p ? 'xb' then '{"xb":50}'::jsonb else '{}'::jsonb end end
$$;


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
  if not (p_cat = any(kniffel_cats(gr.rules))) then raise exception 'Unbekannte Kategorie'; end if;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if pr.scores ? p_cat then raise exception 'Feld schon belegt'; end if;

  isk := gr.dice[1] = all(gr.dice) and gr.dice[1] between 1 and 6;
  jk := coalesce((gr.rules->>'joker')::boolean, true) and isk and pr.scores ? 'kniffel';
  pts := kniffel_points(gr.rules, gr.dice, p_cat, jk);
  bon := case when isk and (pr.scores->>'kniffel')::int = kniffel_xbase(gr.rules) then kniffel_xpts(gr.rules) else 0 end;
  ns := pr.scores || jsonb_build_object(p_cat, pts);
  update game_players set scores = ns, kniffel_bonus = kniffel_bonus + bon,
    total = kniffel_sum(gr.rules, ns, kniffel_bonus + bon) where game_id = p_game and user_id = me;

  select coalesce(sum(cardinality(kniffel_cats(gr.rules)) - (select count(*) from jsonb_object_keys(scores))), 0) into open_left
    from game_players where game_id = p_game;

  if open_left = 0 then
    select user_id, total into top_uid, top_total from game_players where game_id = p_game and not forfeited order by total desc limit 1;
    select total into second_total from game_players where game_id = p_game and not forfeited order by total desc offset 1 limit 1;
    update games set status = 'finished', finished_at = now(), updated_at = now(), current_player = null,
      roll_no = 0, held = array_fill(false, array[kniffel_dice(gr.rules)]),
      winner = case when second_total is not null and second_total = top_total then null else top_uid end,
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game;
    perform award_game(p_game);
    select * into gr from games where id = p_game;
  else
    select user_id into nxt from game_players where game_id = p_game and user_id <> me and not forfeited
      order by case when seat > pr.seat then seat else seat + 100 end limit 1;
    update games set current_player = coalesce(nxt, me), roll_no = 0, held = array_fill(false, array[kniffel_dice(gr.rules)]), updated_at = now(),
      round = (select min((select count(*) from jsonb_object_keys(scores)))::int + 1 from game_players where game_id = p_game),
      last_move = jsonb_build_object('type', 'score', 'by', me, 'cat', p_cat, 'points', pts, 'bonus', bon, 'dice', to_jsonb(gr.dice))
      where id = p_game returning * into gr;
  end if;
  return gr;
end $$;

create or replace function public.async_score(p_game uuid, p_cat text) returns game_players
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; pr game_players; isk boolean; jk boolean; pts int; bon int; ns jsonb;
        open_left int; top_uid uuid; top_total int; second_total int;
begin
  select * into gr from games where id = p_game for update;
  if not found or gr.mode <> 'async' then raise exception 'Spiel nicht gefunden'; end if;
  if gr.status <> 'playing' then raise exception 'Spiel läuft nicht'; end if;
  select * into pr from game_players where game_id = p_game and user_id = me for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  if pr.roll_no < 1 then raise exception 'Erst würfeln'; end if;
  if not (p_cat = any(kniffel_cats(gr.rules))) then raise exception 'Unbekannte Kategorie'; end if;
  if pr.scores ? p_cat then raise exception 'Feld schon belegt'; end if;
  isk := pr.dice[1] = all(pr.dice) and pr.dice[1] between 1 and 6;
  jk := coalesce((gr.rules->>'joker')::boolean, true) and isk and pr.scores ? 'kniffel';
  pts := kniffel_points(gr.rules, pr.dice, p_cat, jk);
  bon := case when isk and (pr.scores->>'kniffel')::int = kniffel_xbase(gr.rules) then kniffel_xpts(gr.rules) else 0 end;
  ns := pr.scores || jsonb_build_object(p_cat, pts);
  update game_players set scores = ns, kniffel_bonus = kniffel_bonus + bon, total = kniffel_sum(gr.rules, ns, kniffel_bonus + bon),
    roll_no = 0, held = array_fill(false, array[kniffel_dice(gr.rules)]) where game_id = p_game and user_id = me returning * into pr;
  select coalesce(sum(cardinality(kniffel_cats(gr.rules)) - (select count(*) from jsonb_object_keys(scores))), 0) into open_left from game_players where game_id = p_game;
  if open_left = 0 and (select count(*) from game_players where game_id = p_game) >= 2 then
    select user_id, total into top_uid, top_total from game_players where game_id = p_game and not forfeited order by total desc limit 1;
    select total into second_total from game_players where game_id = p_game and not forfeited order by total desc offset 1 limit 1;
    update games set status = 'finished', finished_at = now(), updated_at = now(),
      winner = case when second_total = top_total then null else top_uid end,
      last_move = jsonb_build_object('type', 'async_done', 'by', me) where id = p_game;
    perform award_game(p_game);
    select * into pr from game_players where game_id = p_game and user_id = me;
  else
    update games set updated_at = now(),
      last_move = jsonb_build_object('type', case when (select count(*) from jsonb_object_keys(ns)) = cardinality(kniffel_cats(gr.rules)) then 'async_done' else 'async_score' end, 'by', me)
      where id = p_game;
  end if;
  return pr;
end $$;

-- Anzahl der Kniffel für Coins und Statistik
create or replace function public.award_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare gr games; p record; c int; x int; kn int; np int;
begin
  select * into gr from games where id = p_game;
  select count(*) into np from game_players where game_id = p_game;
  for p in select * from game_players where game_id = p_game and reward is null loop
    kn := case when (p.scores->>'kniffel')::int > 0 then 1 else 0 end + p.kniffel_bonus / greatest(1, kniffel_xpts(gr.rules));
    if gr.mode = 'solo' then
      c := p.total / 10 + kn * 20;
      x := p.total / 2;
    else
      c := 25 + p.total / 10 + kn * 20 + case when gr.winner = p.user_id then 50 + 20 * (np - 2) when gr.winner is null and not gr.guest_won then 20 else 0 end;
      x := p.total + case when gr.winner = p.user_id then 150 else 50 end;
    end if;
    update game_players set reward = grant_reward(p.user_id, c, x, 'game',
      jsonb_build_object('game', p_game, 'total', p.total, 'kniffel', kn, 'win', gr.winner = p.user_id))
      where game_id = p_game and user_id = p.user_id;
  end loop;
end $$;

create or replace function public.player_stats(p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := coalesce(p_user, auth.uid()); res jsonb;
begin
  if u is null then raise exception 'Nicht eingeloggt'; end if;
  with alle as (
    select g.id, g.mode, g.winner, g.finished_at, g.guest_won, g.rules->>'variant' = 'six' as is6, p.total, p.scores, p.kniffel_bonus / greatest(1, kniffel_xpts(g.rules)) extra_n,
      (select o.user_id from game_players o where o.game_id = g.id and o.user_id <> u order by o.total desc limit 1) opp,
      (select max(o.total) from game_players o where o.game_id = g.id and o.user_id <> u) opp_total,
      (select count(*) from game_players o where o.game_id = g.id) np
    from games g join game_players p on p.game_id = g.id and p.user_id = u
    where g.status = 'finished'
  ), fin as (  -- Kniffel-Statistik = klassisch; der 6er-Kniffel hat andere Punkte und steht extra
    select * from alle where is6 is not true
  ), six as (
    select * from alle where is6
  ), my_rolls as (
    select * from rolls where user_id = u and cardinality(dice) = 5
  ), faces as (
    select d.v, count(*) n from my_rolls r, unnest(r.dice, r.held) as d(v, h) where not d.h group by d.v
  ), cats as (
    select c.cat, avg((f.scores->>c.cat)::int) avg_pts,
           count(*) filter (where (f.scores->>c.cat)::int = 0) zeros,
           count(*) filter (where (f.scores->>c.cat)::int > 0) hits,
           count(f.scores->>c.cat) n
    from unnest(kniffel_categories()) as c(cat) left join fin f on f.scores ? c.cat group by c.cat
  ), turns as (
    select game_id, round, max(roll_no) rolls from my_rolls group by game_id, round
  )
  select jsonb_build_object(
    'six', (select jsonb_build_object('games', count(*), 'duels', count(*) filter (where mode <> 'solo'),
        'wins', count(*) filter (where mode <> 'solo' and winner = u), 'best', max(total), 'avg', round(avg(total), 1),
        'kniffels', count(*) filter (where (scores->>'kniffel')::int > 0)) from six),
    'games', (select count(*) from fin),
    'duels', (select count(*) from fin where mode <> 'solo'),
    'wins', (select count(*) from fin where mode <> 'solo' and winner = u),
    'losses', (select count(*) from fin where mode <> 'solo' and (guest_won or winner <> u)),
    'draws', (select count(*) from fin where mode <> 'solo' and winner is null and not guest_won),
    'best', (select max(total) from fin),
    'avg', (select round(avg(total), 1) from fin),
    'upperBonusRate', (select round(avg(case when (select sum(value::text::int) from jsonb_each(scores)
        where key in ('ones','twos','threes','fours','fives','sixes')) >= 63 then 1.0 else 0 end), 3) from fin),
    'kniffels', (select count(*) from fin where (scores->>'kniffel')::int = 50)
                + (select coalesce(sum(extra_n), 0) from fin),
    'kniffelRolls', (select count(*) from my_rolls where dice[1] = all(dice)),
    'rolls', (select count(*) from my_rolls),
    'diceRolled', (select coalesce(sum(n), 0) from faces),
    'faces', (select jsonb_object_agg(v::text, n) from faces),
    'avgRollsPerTurn', (select round(avg(rolls), 2) from turns),
    'categories', (select jsonb_object_agg(cat, jsonb_build_object('avg', round(coalesce(avg_pts, 0), 1),
        'zeros', zeros, 'hits', hits, 'n', n)) from cats),
    'history', (select coalesce(jsonb_agg(h order by h->>'at'), '[]'::jsonb) from (
        select jsonb_build_object('id', id, 'at', finished_at, 'total', total, 'mode', mode,
          'opp', case when np > 2 then np || 'er-Runde' else (select display_name from profiles where id = opp) end, 'oppTotal', opp_total,
          'result', case when mode = 'solo' then 'solo' when winner = u then 'win' when winner is null and not guest_won then 'draw' else 'loss' end) h
        from fin order by finished_at desc limit 40) x),
    'opponents', (select coalesce(jsonb_agg(o order by (o->>'games')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('id', o.user_id, 'name', (select display_name from profiles where id = o.user_id),
          'games', count(*), 'wins', count(*) filter (where f.winner = u),
          'losses', count(*) filter (where f.winner = o.user_id), 'best', max(f.total)) o
        from alle f join game_players o on o.game_id = f.id and o.user_id <> u
        where f.mode <> 'solo' group by o.user_id) y)
  ) into res;
  return res;
end $$;

-- Revanche: immer mit den aktuellen Regeln
create or replace function public.rematch(p_game uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); gr games; other uuid; g uuid; r jsonb;
begin
  select * into gr from games where id = p_game for update;
  if not found or not exists (select 1 from game_players where game_id = p_game and user_id = me) then
    raise exception 'Spiel nicht gefunden';
  end if;
  if gr.status <> 'finished' then raise exception 'Spiel ist noch nicht vorbei'; end if;
  if gr.mode = 'paper' or gr.guests is not null then raise exception 'Zettel: einfach einen neuen anfangen'; end if;
  if gr.rematch_id is not null then return gr.rematch_id; end if;
  r := case when gr.rules->>'variant' = 'six' then kniffel_rules(gr.rules || '{"v":4}') else kniffel_rules(gr.rules || '{"xb":50}') end;
  select user_id into other from game_players where game_id = p_game and user_id <> me limit 1;
  if other is null then
    insert into games(mode, status, rules, created_by, current_player)
      values ('solo', 'playing', r, me, me) returning id into g;
    insert into game_players(game_id, user_id, seat) values (g, me, 0);
  else
    insert into games(mode, status, rules, created_by, current_player)
      values (gr.mode, 'playing', r, me,
              -- Verlierer fängt an, bei Unentschieden Zufall; unabhängig: keiner „dran“
              case when gr.mode = 'async' then null else
              coalesce(case when gr.winner = me then other when gr.winner = other then me end,
                       case when random() < 0.5 then me else other end) end)
      returning id into g;
    insert into game_players(game_id, user_id, seat)
      select g, user_id, row_number() over (order by seat) - 1 from game_players where game_id = p_game;
    if (select count(*) from game_players where game_id = g) > 2 and gr.mode <> 'async' then
      update games set current_player = (select user_id from game_players where game_id = g order by random() limit 1) where id = g;
    end if;
  end if;
  update games set rematch_id = g, updated_at = now() where id = p_game;
  return g;
end $$;

-- Zettel
create or replace function public.zettel_bonus_ok(r jsonb, s jsonb, b int) returns boolean
language sql immutable set search_path = public as $$
  select b = 0 or (b > 0 and kniffel_xpts(r) > 0 and b % greatest(1, kniffel_xpts(r)) = 0 and b <= kniffel_xpts(r) * (cardinality(kniffel_cats(r)) - 1) and coalesce(s->>'kniffel', '') = kniffel_xbase(r)::text) $$;

create or replace function public.zettel_ops(p_id uuid, p_ops jsonb) returns zettel
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); z zettel; o jsonb; i int; s jsonb; b int; ps jsonb; cu int; c text; neu boolean;
begin
  select * into z from zettel where id = p_id for update;
  if not found or me is null or not (me = any(z.members)) then raise exception 'Zettel nicht gefunden'; end if;
  if z.status <> 'open' then raise exception 'Zettel ist schon abgeschlossen'; end if;
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) > 300 then raise exception 'Ungültig'; end if;
  if jsonb_array_length(p_ops) = 0 then return z; end if;
  ps := z.players; cu := z.cur;
  for o in select * from jsonb_array_elements(p_ops) loop
    i := (select (n - 1)::int from jsonb_array_elements(ps) with ordinality t(x, n) where x->>'id' = o->>'p');
    if i is null then raise exception 'Spieler nicht gefunden'; end if;
    s := ps->i->'scores'; b := (ps->i->>'bonus')::int; c := o->>'c'; neu := false;
    if c is not null then
      if not (c = any(kniffel_cats(z.rules))) then raise exception 'Unbekannte Kategorie'; end if;
      if o->>'v' is null then s := s - c;
      else
        if not zettel_value_ok(z.rules, c, o->'v') then raise exception 'Unmögliche Punktzahl im Feld %', c; end if;
        neu := not (s ? c);
        s := s || jsonb_build_object(c, (o->>'v')::int);
      end if;
    end if;
    if o->>'n' is not null and (ps->i->>'guest')::boolean and trim(o->>'n') <> '' then
      ps := jsonb_set(ps, array[i::text, 'name'], to_jsonb(left(trim(o->>'n'), 14)));
    end if;
    if o->>'b' is not null then b := (o->>'b')::int; end if;
    if coalesce(s->>'kniffel', '') <> kniffel_xbase(z.rules)::text then b := 0; end if;
    if not zettel_bonus_ok(z.rules, s, b) then raise exception 'Extra-Bonus passt nicht'; end if;
    ps := jsonb_set(ps, array[i::text], (ps->i) || jsonb_build_object('scores', s, 'bonus', b));
    if o->>'cur' is not null then cu := least(greatest((o->>'cur')::int, 0), jsonb_array_length(ps) - 1);
    elsif neu then cu := zettel_next(z.rules, ps, i); end if;
  end loop;
  update zettel set players = ps, cur = cu, rev = rev + 1, updated_at = now() where id = p_id returning * into z;
  return z;
end $$;

create or replace function public.paper_total(r jsonb, p jsonb) returns int
language plpgsql stable set search_path = public as $$
declare v text := kniffel_variant(r); s jsonb := p->'scores'; b int := coalesce((p->>'bonus')::int, 0); c text;
begin
  if jsonb_typeof(s) is distinct from 'object' or (select count(*) from jsonb_object_keys(s)) <> cardinality(kniffel_cats(r)) then
    raise exception 'Zettel ist noch nicht voll'; end if;
  foreach c in array kniffel_cats(r) loop
    if jsonb_typeof(s->c) is distinct from 'number' or not exists (select 1 from kniffel_values where variant = v and cat = c and pts::numeric = (s->>c)::numeric) then
      raise exception 'Unmögliche Punktzahl im Feld %', c; end if;
  end loop;
  if not zettel_bonus_ok(r, s, b) then
    raise exception 'Extra-Bonus passt nicht'; end if;
  return kniffel_sum(r, s, b);
end $$;
