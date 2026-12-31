-- 6er-Kniffel, Regeln Version 3 (rules.v = 3): Kleine Straße 30, Große Straße 40, Autobahn 50, Full House 25, 6er-Kniffel 75.
-- Alles andere wie v2. Partien und Zettel mit v2 oder ohne v laufen unverändert weiter; offene Zettel lassen sich auf Wunsch umrechnen.
create or replace function public.kniffel_rules(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when p->>'variant' = 'six' then '{"variant":"six","extraBonus":false,"joker":false}'::jsonb
      || case when p->>'v' = '2' then '{"v":2}'::jsonb when p->>'v' = '3' then '{"v":3}'::jsonb else '{}'::jsonb end
    else jsonb_build_object(
      'extraBonus', coalesce((p->>'extraBonus')::boolean, true),
      'joker', coalesce((p->>'joker')::boolean, true)) end
$$;

create or replace function public.kniffel_cats(r jsonb) returns text[]
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' in ('2', '3') then array['ones','twos','threes','fours','fives','sixes',
      'twoPairs','threePairs','threeKind','fourKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','superChance','under10','over33','kniffel5','kniffel']
    when r->>'variant' = 'six' then array['ones','twos','threes','fours','fives','sixes',
      'onePair','twoPairs','threePairs','threeKind','fourKind','fiveKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','under10','over33','kniffel5','kniffel']
    else kniffel_categories() end
$$;

-- Spiegel von scoreForSix3 (src/lib/scoring.ts), gesichert über src/lib/vectors6v3.json
create or replace function public.kniffel6_fixed3(cat text) returns int
language sql immutable set search_path = public as $$
  select case cat when 'smallStraight' then 30 when 'largeStraight' then 40 when 'fullStraight' then 50 when 'fullHouse' then 25 when 'kniffel' then 75 end $$;
create or replace function public.kniffel6_score3(d int[], cat text) returns int
language sql immutable set search_path = public as $$
  select case when kniffel6_score2(d, cat) > 0 then coalesce(kniffel6_fixed3(cat), kniffel6_score2(d, cat)) else 0 end $$;

create or replace function public.kniffel_points(r jsonb, d int[], cat text, joker boolean) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' = '3' then kniffel6_score3(d, cat)
    when r->>'variant' = 'six' and r->>'v' = '2' then kniffel6_score2(d, cat)
    when r->>'variant' = 'six' then kniffel6_score(d, cat) else kniffel_score(d, cat, joker) end
$$;

create or replace function public.kniffel_sum(r jsonb, scores jsonb, bonus int) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' then
      up + low + coalesce(bonus, 0) + case when up >= case when r->>'v' in ('2', '3') then 73 else 84 end then 100 else 0 end
    else kniffel_total(scores, bonus) end
  from (select coalesce(sum(value::text::int) filter (where key in ('ones','twos','threes','fours','fives','sixes')), 0)::int up,
               coalesce(sum(value::text::int) filter (where key not in ('ones','twos','threes','fours','fives','sixes')), 0)::int low
        from jsonb_each(scores)) t
$$;

create or replace function public.kniffel_variant(r jsonb) returns text
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' = '3' then 'six3' when r->>'variant' = 'six' and r->>'v' = '2' then 'six2' else coalesce(r->>'variant', 'classic') end
$$;
delete from public.kniffel_values where variant = 'six3';
insert into public.kniffel_values
  select distinct 'six3', c, kniffel6_score3(array[a,b,d,e,f,g], c)
    from generate_series(1,6) a, generate_series(a,6) b, generate_series(b,6) d, generate_series(d,6) e, generate_series(e,6) f, generate_series(f,6) g,
      unnest(kniffel_cats('{"variant":"six","v":3}')) c
  union select 'six3', c, 0 from unnest(kniffel_cats('{"variant":"six","v":3}')) c;

-- Revanche: 6er immer nach den aktuellen Regeln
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
  r := case when gr.rules->>'variant' = 'six' then kniffel_rules('{"variant":"six","v":3}') else gr.rules end;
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

-- Zusätzlich: { p: Gast, n: neuer Name } benennt einen Gast um (Spiegel von applyOp)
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
    if coalesce(s->>'kniffel', '') <> '50' then b := 0; end if;
    if not zettel_bonus_ok(z.rules, s, b) then raise exception 'Extra-Bonus passt nicht'; end if;
    ps := jsonb_set(ps, array[i::text], (ps->i) || jsonb_build_object('scores', s, 'bonus', b));
    if o->>'cur' is not null then cu := least(greatest((o->>'cur')::int, 0), jsonb_array_length(ps) - 1);
    elsif neu then cu := zettel_next(z.rules, ps, i); end if;
  end loop;
  update zettel set players = ps, cur = cu, rev = rev + 1, updated_at = now() where id = p_id returning * into z;
  return z;
end $$;

-- Offenen Zettel von v2 auf die aktuellen Punkte umrechnen (Spiegel von upgrade in src/lib/zettel.ts). Gestrichen bleibt gestrichen.
create or replace function public.zettel_upgrade(p_id uuid) returns zettel
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); z zettel;
begin
  select * into z from zettel where id = p_id for update;
  if not found or me is null or not (me = any(z.members)) then raise exception 'Zettel nicht gefunden'; end if;
  if z.status <> 'open' then raise exception 'Zettel ist schon abgeschlossen'; end if;
  if kniffel_variant(z.rules) <> 'six2' then return z; end if;
  update zettel set rules = kniffel_rules('{"variant":"six","v":3}'), rev = rev + 1, updated_at = now(),
    players = (select jsonb_agg(x || jsonb_build_object('scores', coalesce((select jsonb_object_agg(key,
        case when value::text::int > 0 then coalesce(kniffel6_fixed3(key), value::text::int) else 0 end) from jsonb_each(x->'scores')), '{}'::jsonb)) order by n)
      from jsonb_array_elements(z.players) with ordinality t(x, n))
    where id = p_id returning * into z;
  return z;
end $$;
revoke all on function public.zettel_upgrade(uuid) from public, anon;
grant execute on function public.zettel_upgrade(uuid) to authenticated;
