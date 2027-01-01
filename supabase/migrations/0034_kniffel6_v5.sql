-- 6er-Kniffel, Regeln Version 5 (rules.v = 5): Kleine Straße = vier in Folge, Große Straße = fünf in Folge (auch 1-2-3-4-5).
-- Punkte (30/40) und alles andere wie v4. Partien mit älteren Regeln bleiben, offene Zettel lassen sich umrechnen.
create or replace function public.kniffel6_score5(d int[], cat text) returns int
language plpgsql immutable set search_path = public as $$
declare need int; i int;
begin
  if cat not in ('smallStraight', 'largeStraight') then return kniffel6_score3(d, cat); end if;
  if coalesce(array_length(d, 1), 0) <> 6 or exists (select 1 from unnest(d) x where x is null or x not between 1 and 6) then return 0; end if;
  need := case cat when 'smallStraight' then 4 else 5 end;
  for i in 1..7 - need loop
    if d @> array(select generate_series(i, i + need - 1)) then return kniffel6_fixed3(cat); end if;
  end loop;
  return 0;
end $$;
revoke all on function public.kniffel6_score5(int[], text) from public, anon, authenticated;


create or replace function public.kniffel_rules(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when p->>'variant' = 'six' then '{"variant":"six","extraBonus":false,"joker":false}'::jsonb
      || case when p->>'v' in ('2', '3', '4', '5') then jsonb_build_object('v', (p->>'v')::int) else '{}'::jsonb end
      || case when p->>'v' in ('4', '5') and coalesce((p->>'extraBonus')::boolean, false) then '{"extraBonus":true,"xb":75}'::jsonb else '{}'::jsonb end
    else jsonb_build_object(
      'extraBonus', coalesce((p->>'extraBonus')::boolean, true),
      'joker', coalesce((p->>'joker')::boolean, true))
      || case when p is null or p ? 'xb' then '{"xb":50}'::jsonb else '{}'::jsonb end end
$$;

create or replace function public.kniffel_cats(r jsonb) returns text[]
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' in ('2', '3', '4', '5') then array['ones','twos','threes','fours','fives','sixes',
      'twoPairs','threePairs','threeKind','fourKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','superChance','under10','over33','kniffel5','kniffel']
    when r->>'variant' = 'six' then array['ones','twos','threes','fours','fives','sixes',
      'onePair','twoPairs','threePairs','threeKind','fourKind','fiveKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','under10','over33','kniffel5','kniffel']
    else kniffel_categories() end
$$;

create or replace function public.kniffel_points(r jsonb, d int[], cat text, joker boolean) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' = '5' then kniffel6_score5(d, cat)
    when r->>'variant' = 'six' and r->>'v' in ('3', '4') then kniffel6_score3(d, cat)
    when r->>'variant' = 'six' and r->>'v' = '2' then kniffel6_score2(d, cat)
    when r->>'variant' = 'six' then kniffel6_score(d, cat) else kniffel_score(d, cat, joker) end
$$;

create or replace function public.kniffel_sum(r jsonb, scores jsonb, bonus int) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' then
      up + low + coalesce(bonus, 0) + case when up >= case when r->>'v' in ('2', '3', '4', '5') then 73 else 84 end
        then case when r->>'v' in ('4', '5') then 45 else 100 end else 0 end
    else kniffel_total(scores, bonus) end
  from (select coalesce(sum(value::text::int) filter (where key in ('ones','twos','threes','fours','fives','sixes')), 0)::int up,
               coalesce(sum(value::text::int) filter (where key not in ('ones','twos','threes','fours','fives','sixes')), 0)::int low
        from jsonb_each(scores)) t
$$;

-- Mögliche Punkte je Feld: v5 = v4 = v3
create or replace function public.kniffel_variant(r jsonb) returns text
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' in ('3', '4', '5') then 'six3' when r->>'variant' = 'six' and r->>'v' = '2' then 'six2' else coalesce(r->>'variant', 'classic') end
$$;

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
  r := case when gr.rules->>'variant' = 'six' then kniffel_rules(gr.rules || '{"v":5}') else kniffel_rules(gr.rules || '{"xb":50}') end;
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

create or replace function public.zettel_upgrade(p_id uuid) returns zettel
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); z zettel;
begin
  select * into z from zettel where id = p_id for update;
  if not found or me is null or not (me = any(z.members)) then raise exception 'Zettel nicht gefunden'; end if;
  if z.status <> 'open' then raise exception 'Zettel ist schon abgeschlossen'; end if;
  if kniffel_variant(z.rules) not in ('six2', 'six3') or z.rules->>'v' = '5' then return z; end if;
  update zettel set rules = kniffel_rules(z.rules || '{"v":5}'), rev = rev + 1, updated_at = now(),
    players = (select jsonb_agg(x || jsonb_build_object('scores', coalesce((select jsonb_object_agg(key,
        case when value::text::int > 0 then coalesce(kniffel6_fixed3(key), value::text::int) else 0 end) from jsonb_each(x->'scores')), '{}'::jsonb)) order by n)
      from jsonb_array_elements(z.players) with ordinality t(x, n))
    where id = p_id returning * into z;
  return z;
end $$;
