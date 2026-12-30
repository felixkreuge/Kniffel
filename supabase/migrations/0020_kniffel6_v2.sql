-- 6er-Kniffel, Regeln Version 2 (rules.v = 2): „Ein Paar“ und „Fünferpasch“ weg, Superchance neu, feste Werte, Bonus ab 73.
-- Partien und Zettel ohne v laufen mit den alten Regeln (23 Felder, Bonus ab 84) unverändert weiter.
create or replace function public.kniffel_rules(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when p->>'variant' = 'six' then '{"variant":"six","extraBonus":false,"joker":false}'::jsonb
      || case when p->>'v' = '2' then '{"v":2}'::jsonb else '{}'::jsonb end
    else jsonb_build_object(
      'extraBonus', coalesce((p->>'extraBonus')::boolean, true),
      'joker', coalesce((p->>'joker')::boolean, true)) end
$$;

create or replace function public.kniffel_cats(r jsonb) returns text[]
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' = '2' then array['ones','twos','threes','fours','fives','sixes',
      'twoPairs','threePairs','threeKind','fourKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','superChance','under10','over33','kniffel5','kniffel']
    when r->>'variant' = 'six' then array['ones','twos','threes','fours','fives','sixes',
      'onePair','twoPairs','threePairs','threeKind','fourKind','fiveKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','under10','over33','kniffel5','kniffel']
    else kniffel_categories() end
$$;

-- Spiegel von scoreForSix2 (src/lib/scoring.ts), gesichert über src/lib/vectors6v2.json
create or replace function public.kniffel6_score2(d int[], cat text) returns int
language plpgsql immutable set search_path = public as $$
declare s int := 0; v int; m int;
begin
  if coalesce(array_length(d, 1), 0) <> 6 then return 0; end if;
  foreach v in array d loop
    if v is null or v < 1 or v > 6 then return 0; end if;
    s := s + v;
  end loop;
  select max(n) into m from (select count(*) n from unnest(d) x group by x) t;
  case cat
    when 'twoPairs' then return case when kniffel6_score(d, cat) > 0 then s else 0 end;
    when 'threeKind' then return case when m >= 3 then s else 0 end;
    when 'fourKind' then return case when m >= 4 then s else 0 end;
    when 'threePairs' then return case when kniffel6_score(d, cat) > 0 then 35 else 0 end;
    when 'tower' then return case when kniffel6_score(d, cat) > 0 then 40 else 0 end;
    when 'villa' then return case when kniffel6_score(d, cat) > 0 then 45 else 0 end;
    when 'superChance' then return s * 2;
    when 'under10' then return case when s <= 10 then 40 else 0 end;
    when 'over33' then return case when s >= 33 then 40 else 0 end;
    else return kniffel6_score(d, cat);
  end case;
end $$;

create or replace function public.kniffel_points(r jsonb, d int[], cat text, joker boolean) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' = '2' then kniffel6_score2(d, cat)
    when r->>'variant' = 'six' then kniffel6_score(d, cat) else kniffel_score(d, cat, joker) end
$$;

create or replace function public.kniffel_sum(r jsonb, scores jsonb, bonus int) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' then
      up + low + coalesce(bonus, 0) + case when up >= case when r->>'v' = '2' then 73 else 84 end then 100 else 0 end
    else kniffel_total(scores, bonus) end
  from (select coalesce(sum(value::text::int) filter (where key in ('ones','twos','threes','fours','fives','sixes')), 0)::int up,
               coalesce(sum(value::text::int) filter (where key not in ('ones','twos','threes','fours','fives','sixes')), 0)::int low
        from jsonb_each(scores)) t
$$;

-- Mögliche Punktzahlen je Regel-Version (0 = gestrichen, geht überall)
create or replace function public.kniffel_variant(r jsonb) returns text
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' = '2' then 'six2' else coalesce(r->>'variant', 'classic') end
$$;
delete from public.kniffel_values where variant = 'six2';
insert into public.kniffel_values
  select distinct 'six2', c, kniffel6_score2(array[a,b,d,e,f,g], c)
    from generate_series(1,6) a, generate_series(a,6) b, generate_series(b,6) d, generate_series(d,6) e, generate_series(e,6) f, generate_series(f,6) g,
      unnest(kniffel_cats('{"variant":"six","v":2}')) c
  union select 'six2', c, 0 from unnest(kniffel_cats('{"variant":"six","v":2}')) c;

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
  if b <> 0 and (b < 0 or b % 100 <> 0 or b > 1200 or not coalesce((r->>'extraBonus')::boolean, false) or (s->>'kniffel')::int <> 50) then
    raise exception 'Extra-Bonus passt nicht'; end if;
  return kniffel_sum(r, s, b);
end $$;
revoke all on function public.paper_total(jsonb, jsonb) from public, anon, authenticated;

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
  r := case when gr.rules->>'variant' = 'six' then kniffel_rules('{"variant":"six","v":2}') else gr.rules end;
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
