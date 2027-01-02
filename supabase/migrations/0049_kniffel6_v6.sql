-- 6er-Kniffel, Regeln Version 6 (rules.v = 6): Paare dürfen gleich sein. Vier Gleiche = zwei Paare, sechs Gleiche = drei Paare.
-- Damit zählt ein Großes Full House (4 + 2) auch als Drei Paare. Alles andere wie v5. Ältere Partien behalten ihre Regeln.
create or replace function public.kniffel6_score6(d int[], cat text) returns int
language plpgsql immutable set search_path = public as $$
declare pairs int;
begin
  if cat not in ('twoPairs', 'threePairs') then return kniffel6_score5(d, cat); end if;
  if coalesce(array_length(d, 1), 0) <> 6 or exists (select 1 from unnest(d) x where x is null or x not between 1 and 6) then return 0; end if;
  select sum(n / 2) into pairs from (select count(*) n from unnest(d) x group by x) t;
  if cat = 'threePairs' then return case when pairs >= 3 then 35 else 0 end; end if;
  return case when pairs >= 2 then (select sum(x) from unnest(d) x) else 0 end;
end $$;
revoke all on function public.kniffel6_score6(int[], text) from public, anon, authenticated;

create or replace function public.kniffel_rules(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when p->>'variant' = 'six' then '{"variant":"six","extraBonus":false,"joker":false}'::jsonb
      || case when p->>'v' in ('2', '3', '4', '5', '6') then jsonb_build_object('v', (p->>'v')::int) else '{}'::jsonb end
      || case when p->>'v' in ('4', '5', '6') and coalesce((p->>'extraBonus')::boolean, false) then '{"extraBonus":true,"xb":75}'::jsonb else '{}'::jsonb end
    else jsonb_build_object(
      'extraBonus', coalesce((p->>'extraBonus')::boolean, true),
      'joker', coalesce((p->>'joker')::boolean, true))
      || case when p is null or p ? 'xb' then '{"xb":50}'::jsonb else '{}'::jsonb end end
    || case when p->'secret' = 'true' then '{"secret":true}'::jsonb else '{}'::jsonb end
$$;

create or replace function public.kniffel_cats(r jsonb) returns text[]
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' in ('2', '3', '4', '5', '6') then array['ones','twos','threes','fours','fives','sixes',
      'twoPairs','threePairs','threeKind','fourKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','superChance','under10','over33','kniffel5','kniffel']
    when r->>'variant' = 'six' then array['ones','twos','threes','fours','fives','sixes',
      'onePair','twoPairs','threePairs','threeKind','fourKind','fiveKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','under10','over33','kniffel5','kniffel']
    else kniffel_categories() end
$$;

create or replace function public.kniffel_points(r jsonb, d int[], cat text, joker boolean) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' = '6' then kniffel6_score6(d, cat)
    when r->>'variant' = 'six' and r->>'v' = '5' then kniffel6_score5(d, cat)
    when r->>'variant' = 'six' and r->>'v' in ('3', '4') then kniffel6_score3(d, cat)
    when r->>'variant' = 'six' and r->>'v' = '2' then kniffel6_score2(d, cat)
    when r->>'variant' = 'six' then kniffel6_score(d, cat) else kniffel_score(d, cat, joker) end
$$;

create or replace function public.kniffel_sum(r jsonb, scores jsonb, bonus int) returns int
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' then
      up + low + coalesce(bonus, 0) + case when up >= case when r->>'v' in ('2', '3', '4', '5', '6') then 73 else 84 end
        then case when r->>'v' in ('4', '5', '6') then 45 else 100 end else 0 end
    else kniffel_total(scores, bonus) end
  from (select coalesce(sum(value::text::int) filter (where key in ('ones','twos','threes','fours','fives','sixes')), 0)::int up,
               coalesce(sum(value::text::int) filter (where key not in ('ones','twos','threes','fours','fives','sixes')), 0)::int low
        from jsonb_each(scores)) t
$$;

-- Mögliche Punkte je Feld: eigene Liste, weil Zwei Paare jetzt schon ab 6 Punkten geht
create or replace function public.kniffel_variant(r jsonb) returns text
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' and r->>'v' = '6' then 'six6' when r->>'variant' = 'six' and r->>'v' in ('3', '4', '5') then 'six3' when r->>'variant' = 'six' and r->>'v' = '2' then 'six2' else coalesce(r->>'variant', 'classic') end
$$;

delete from public.kniffel_values where variant = 'six6';
insert into public.kniffel_values
  select distinct 'six6', c, kniffel6_score6(array[a,b,d,e,f,g], c)
  from generate_series(1,6) a, generate_series(a,6) b, generate_series(b,6) d, generate_series(d,6) e, generate_series(e,6) f, generate_series(f,6) g,
    unnest(kniffel_cats('{"variant":"six","v":6}')) c
  union select 'six6', c, 0 from unnest(kniffel_cats('{"variant":"six","v":6}')) c;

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
  r := case when gr.rules->>'variant' = 'six' then kniffel_rules(gr.rules || '{"v":6}') else kniffel_rules(gr.rules || '{"xb":50}') end;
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
  if kniffel_variant(z.rules) not in ('six2', 'six3') then return z; end if;
  update zettel set rules = kniffel_rules(z.rules || '{"v":6}'), rev = rev + 1, updated_at = now(),
    players = (select jsonb_agg(x || jsonb_build_object('scores', coalesce((select jsonb_object_agg(key,
        case when value::text::int > 0 then coalesce(kniffel6_fixed3(key), value::text::int) else 0 end) from jsonb_each(x->'scores')), '{}'::jsonb)) order by n)
      from jsonb_array_elements(z.players) with ordinality t(x, n))
    where id = p_id returning * into z;
  return z;
end $$;

create or replace function public.kniffel_reward(r jsonb, scores jsonb, xtra int, total int, np int, win boolean, draw boolean, solo boolean) returns jsonb
language plpgsql immutable set search_path = public as $$
declare six boolean := r->>'variant' is not distinct from 'six'; w jsonb := coin_rules()->case when six then 'six' else 'classic' end;
  parts jsonb := '[]'; up int; kn int; k5 int; c int;
begin
  if not solo then parts := parts || jsonb_build_object('k', 'play', 'n', w->'play'); end if;
  parts := parts || jsonb_build_object('k', 'points', 'n', total / 10);
  if not solo and win then parts := parts || jsonb_build_object('k', 'win', 'n', (w->>'win')::int + (w->>'more')::int * greatest(0, np - 2));
  elsif not solo and draw then parts := parts || jsonb_build_object('k', 'draw', 'n', w->'draw'); end if;
  kn := case when (scores->>'kniffel')::int > 0 then 1 else 0 end + xtra / greatest(1, kniffel_xpts(r));
  if kn > 0 then parts := parts || jsonb_build_object('k', case when six then 'kniffel6' else 'kniffel' end, 'x', kn, 'n', kn * (w->>'kniffel')::int); end if;
  k5 := case when six and (scores->>'kniffel5')::int > 0 then 1 else 0 end;
  if k5 > 0 then parts := parts || jsonb_build_object('k', 'kniffel5', 'n', w->'kniffel5'); end if;
  select coalesce(sum(value::text::int), 0) into up from jsonb_each(scores) where key in ('ones', 'twos', 'threes', 'fours', 'fives', 'sixes');
  if up >= (case when not six then 63 when r->>'v' in ('2', '3', '4', '5', '6') then 73 else 84 end) then
    parts := parts || jsonb_build_object('k', 'upper', 'n', w->'upper'); end if;
  if not exists (select 1 from unnest(kniffel_cats(r)) k where coalesce((scores->>k)::int, 0) = 0) then
    parts := parts || jsonb_build_object('k', 'full', 'n', w->'full'); end if;
  select sum((x->>'n')::int) into c from jsonb_array_elements(parts) x;
  return jsonb_build_object('coins', c, 'kniffel', kn, 'parts', parts,
    'xp', case when solo then total / 2 else total + (w->>(case when win then 'xpWin' else 'xpPlay' end))::int end);
end $$;

-- Kalle: Drei Paare gelingen jetzt öfter
create or replace function public.kniffel_bot_six(r jsonb, d int[], open text[], out cat text, out val numeric)
language sql immutable set search_path = public as $$
  select c, kniffel_points(r, d, c, false) - case when c = 'threePairs' and r->>'v' = '6' then 4 else 0 end - coalesce(('{"ones":3,"twos":6.5,"threes":10,"fours":13.5,"fives":17,"sixes":20.5,"twoPairs":24,"threePairs":18,"threeKind":24,"fourKind":17,
    "smallStraight":26,"largeStraight":29,"fullStraight":19,"fullHouse":21,"villa":16,"tower":16,"chance":23,"superChance":48,"under10":10,"over33":10,"kniffel5":15,"kniffel":5}'::jsonb->>c)::numeric, 0) v
  from unnest(open) c order by 2 desc, 1 limit 1 $$;
