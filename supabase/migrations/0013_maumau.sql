-- 🃏 Mau-Mau: 32 Karten, 5 pro Spieler. Karte c: Farbe = c/8 (♥ ♦ ♠ ♣), Rang = c%8 (7,8,9,10,B,D,K,A)

create or replace function public.mm_suit(c int) returns int language sql immutable as $$ select c / 8 $$;
create or replace function public.mm_rank(c int) returns int language sql immutable as $$ select c % 8 $$;
create or replace function public.mm_points(c int) returns int language sql immutable as $$
  select (array[7, 8, 9, 10, 2, 3, 4, 11])[c % 8 + 1] $$;

-- Karte vom Stapel (mischt Ablage neu ein, wenn leer)
create or replace function public.mm_draw_cards(p_id uuid, p_user uuid, p_n int) returns int
language plpgsql security definer set search_path = public as $$
declare h jsonb; deck jsonb; disc jsonb; got int := 0; i int;
begin
  select data into h from match_hidden where match_id = p_id for update;
  deck := h->'deck'; disc := coalesce(h->'discard', '[]'::jsonb);
  for i in 1..p_n loop
    if jsonb_array_length(deck) = 0 then
      if jsonb_array_length(disc) = 0 then exit; end if;
      select jsonb_agg(x order by random()) into deck from jsonb_array_elements(disc) x;
      disc := '[]'::jsonb;
    end if;
    update match_private set data = jsonb_set(data, '{hand}', (data->'hand') || (deck->0)) where match_id = p_id and user_id = p_user;
    deck := deck - 0; got := got + 1;
  end loop;
  update match_hidden set data = jsonb_build_object('deck', deck, 'discard', disc) where match_id = p_id;
  perform mm_sync_counts(p_id);
  update match_players set public = public || jsonb_build_object('drawn', coalesce((public->>'drawn')::int, 0) + got) where match_id = p_id and user_id = p_user;
  perform match_log(p_id, p_user, 'draw', jsonb_build_object('n', got, 'want', p_n));
  return got;
end $$;

create or replace function public.mm_sync_counts(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update matches set state = jsonb_set(state, '{counts}',
    (select coalesce(jsonb_object_agg(user_id::text, jsonb_array_length(coalesce(data->'hand', '[]'))), '{}') from match_private where match_id = p_id))
  where id = p_id;
end $$;

-- Nächster Spieler in Spielrichtung
create or replace function public.mm_next(p_id uuid, p_from uuid, p_steps int) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare ord jsonb; n int; i int;
begin
  select state->'order' into ord from matches where id = p_id;
  n := jsonb_array_length(ord);
  select idx - 1 into i from jsonb_array_elements_text(ord) with ordinality t(u, idx) where u = p_from::text;
  return (ord->>(((coalesce(i, 0) + p_steps) % n + n) % n))::uuid;
end $$;

create or replace function public.mm_deal(p_id uuid, p_starter uuid) returns void
language plpgsql security definer set search_path = public as $$
declare deck jsonb; p record; k int := 0; top int;
begin
  select jsonb_agg(c order by random()) into deck from generate_series(0, 31) c;
  for p in select user_id from match_players where match_id = p_id and not forfeited and (select state->'order' from matches where id = p_id) ? user_id::text order by seat loop
    update match_private set data = jsonb_build_object('hand', (select jsonb_agg(deck->(k + i)) from generate_series(0, 4) i)) where match_id = p_id and user_id = p.user_id;
    k := k + 5;
  end loop;
  top := (deck->>k)::int;
  perform match_log(p_id, null, 'deal', jsonb_build_object('top', top, 'starter', p_starter,
    'hands', (select jsonb_object_agg(user_id::text, data->'hand') from match_private where match_id = p_id and data ? 'hand' and jsonb_array_length(data->'hand') > 0)));
  deck := (select coalesce(jsonb_agg(x order by o), '[]'::jsonb) from jsonb_array_elements(deck) with ordinality t(x, o) where o > k + 1);
  insert into match_hidden(match_id, data) values (p_id, jsonb_build_object('deck', deck, 'discard', '[]'::jsonb))
    on conflict (match_id) do update set data = excluded.data;
  update matches set state = state || jsonb_build_object('top', top, 'wish', null, 'pending7', 0, 'drew', false, 'phase', 'play', 'starter', p_starter),
    turn = p_starter, deadline = case when mode = 'live' then now() + interval '30 seconds' end, updated_at = now()
  where id = p_id;
  perform mm_sync_counts(p_id);
end $$;

create or replace function public.maumau_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ord jsonb; st uuid;
begin
  select jsonb_agg(user_id::text order by seat) into ord from match_players where match_id = p_id;
  update matches set settings = jsonb_build_object(
      'seven', coalesce((settings->>'seven')::boolean, true), 'stack7', coalesce((settings->>'stack7')::boolean, true),
      'eight', coalesce((settings->>'eight')::boolean, true), 'jack', coalesce((settings->>'jack')::boolean, true),
      'ace', coalesce((settings->>'ace')::boolean, false), 'rounds', coalesce(settings->>'rounds', 'multi')),
    state = jsonb_build_object('order', ord, 'round', 1, 'points', (select jsonb_object_agg(user_id::text, 0) from match_players where match_id = p_id), 'progress', 0)
  where id = p_id;
  select user_id into st from match_players where match_id = p_id order by random() limit 1;
  perform mm_deal(p_id, st);
end $$;

-- Zug weitergeben (inkl. Aussetzen)
create or replace function public.mm_advance(p_id uuid, p_from uuid, p_steps int) returns void
language plpgsql security definer set search_path = public as $$
begin
  update matches set turn = mm_next(p_id, p_from, p_steps),
    deadline = case when mode = 'live' then now() + interval '30 seconds' end, updated_at = now(),
    state = state || jsonb_build_object('drew', false, 'progress', coalesce((state->>'progress')::int, 0) + 1)
  where id = p_id;
end $$;

-- Runde vorbei: Punkte zählen, ggf. Spielende oder neue Runde
create or replace function public.mm_round_end(p_id uuid, p_winner uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; pts jsonb; p record; hands jsonb := '{}'; add int; best int; winners uuid[]; ord jsonb;
begin
  select * into m from matches where id = p_id for update;
  pts := m.state->'points';
  for p in select user_id, data->'hand' hand from match_private where match_id = p_id loop
    add := (select coalesce(sum(mm_points(x::text::int)), 0) from jsonb_array_elements(coalesce(p.hand, '[]')) x);
    if pts ? p.user_id::text then pts := jsonb_set(pts, array[p.user_id::text], to_jsonb((pts->>p.user_id::text)::int + add)); end if;
    hands := hands || jsonb_build_object(p.user_id::text, coalesce(p.hand, '[]'));
  end loop;
  update match_players set public = public || jsonb_build_object('rounds', coalesce((public->>'rounds')::int, 0) + 1)
    where match_id = p_id and user_id = p_winner;
  perform match_log(p_id, p_winner, 'round', jsonb_build_object('round', m.state->'round', 'points', pts));
  update match_players mp set score = coalesce((pts->>mp.user_id::text)::int, 0) where match_id = p_id;
  update matches set state = state || jsonb_build_object('points', pts, 'lastRound', jsonb_build_object('winner', p_winner, 'hands', hands, 'round', state->'round'))
    where id = p_id returning * into m;
  if m.settings->>'rounds' = 'single' then
    perform match_finish(p_id, array[p_winner]); return;
  end if;
  if exists (select 1 from jsonb_each_text(pts) where value::int >= 100) then
    select min(value::int) into best from jsonb_each_text(pts) where (m.state->'order') ? key;
    select array_agg(key::uuid) into winners from jsonb_each_text(pts) where value::int = best and (m.state->'order') ? key;
    update matches set state = state || jsonb_build_object('phase', 'over') where id = p_id;
    perform match_finish(p_id, winners); return;
  end if;
  update matches set state = jsonb_set(state, '{round}', to_jsonb((state->>'round')::int + 1)) where id = p_id;
  perform mm_deal(p_id, mm_next(p_id, (m.state->>'starter')::uuid, 1));
end $$;

create or replace function public.mm_check(p_id uuid) returns matches
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id and game = 'maumau' for update;
  if not found or m.status <> 'playing' or m.state->>'phase' <> 'play' then raise exception 'Spiel läuft nicht'; end if;
  if m.turn is distinct from auth.uid() then raise exception 'Du bist nicht dran'; end if;
  return m;
end $$;

create or replace function public.maumau_play(p_id uuid, p_card int, p_wish int default null, p_mau boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; hand jsonb; top int; rk int; ok boolean; left_n int; steps int := 1; penalty boolean := false; s jsonb;
begin
  m := mm_check(p_id); s := m.settings;
  select data->'hand' into hand from match_private where match_id = p_id and user_id = me for update;
  if not hand @> to_jsonb(p_card) then raise exception 'Die Karte hast du nicht'; end if;
  top := (m.state->>'top')::int; rk := mm_rank(p_card);
  if (m.state->>'pending7')::int > 0 then
    ok := rk = 0 and (s->>'stack7')::boolean;
    if not ok then raise exception 'Du musst % Karten ziehen – oder eine 7 drauflegen', m.state->>'pending7'; end if;
  elsif rk = 4 and (s->>'jack')::boolean then
    ok := true;
  elsif m.state->>'wish' is not null and m.state->>'wish' <> 'null' then
    ok := mm_suit(p_card) = (m.state->>'wish')::int;
  else
    ok := mm_suit(p_card) = mm_suit(top) or rk = mm_rank(top);
  end if;
  if not ok then raise exception 'Passt nicht'; end if;
  if rk = 4 and (s->>'jack')::boolean and (p_wish is null or p_wish not between 0 and 3) then raise exception 'Welche Farbe wünschst du dir?'; end if;

  hand := hand - (select (idx - 1)::int from jsonb_array_elements(hand) with ordinality t(x, idx) where x::text::int = p_card limit 1);
  update match_private set data = jsonb_set(data, '{hand}', hand) where match_id = p_id and user_id = me;
  update match_hidden set data = jsonb_set(data, '{discard}', coalesce(data->'discard', '[]') || to_jsonb(top)) where match_id = p_id;
  update matches set state = state || jsonb_build_object('top', p_card, 'wish', case when rk = 4 and (s->>'jack')::boolean then to_jsonb(p_wish) else 'null'::jsonb end,
      'pending7', case when rk = 0 and (s->>'seven')::boolean then (state->>'pending7')::int + 2 else 0 end,
      'last', jsonb_build_object('by', me, 'card', p_card, 'wish', p_wish))
    where id = p_id;
  left_n := jsonb_array_length(hand);
  perform match_log(p_id, me, 'play', jsonb_build_object('card', p_card, 'wish', p_wish, 'mau', p_mau, 'left', left_n));
  -- „Mau!“ vergessen → 2 Strafkarten
  if left_n = 1 and not p_mau then
    perform mm_draw_cards(p_id, me, 2); penalty := true;
    update match_players set public = public || jsonb_build_object('maumiss', coalesce((public->>'maumiss')::int, 0) + 1) where match_id = p_id and user_id = me;
    update matches set state = state || jsonb_build_object('last', (state->'last') || '{"penalty": true}'::jsonb) where id = p_id;
  end if;
  perform mm_sync_counts(p_id);
  if left_n = 0 then
    perform mm_round_end(p_id, me);
    return jsonb_build_object('roundWon', true);
  end if;
  if rk = 7 and (s->>'ace')::boolean then
    update matches set state = state || jsonb_build_object('drew', false), deadline = case when mode = 'live' then now() + interval '30 seconds' end, updated_at = now() where id = p_id;
    return jsonb_build_object('again', true, 'penalty', penalty);
  end if;
  if rk = 1 and (s->>'eight')::boolean then steps := 2; end if;
  perform mm_advance(p_id, me, steps);
  return jsonb_build_object('penalty', penalty);
end $$;

create or replace function public.maumau_draw(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; n int;
begin
  m := mm_check(p_id);
  if (m.state->>'pending7')::int > 0 then
    n := mm_draw_cards(p_id, me, (m.state->>'pending7')::int);
    update matches set state = state || jsonb_build_object('pending7', 0, 'last', jsonb_build_object('by', me, 'drew', n)) where id = p_id;
    perform mm_advance(p_id, me, 1);
    return jsonb_build_object('drew', n, 'passed', true);
  end if;
  if (m.state->>'drew')::boolean then raise exception 'Schon gezogen – leg eine Karte oder passe'; end if;
  n := mm_draw_cards(p_id, me, 1);
  update matches set state = state || jsonb_build_object('drew', true, 'last', jsonb_build_object('by', me, 'drew', n)), updated_at = now() where id = p_id;
  return jsonb_build_object('drew', n);
end $$;

create or replace function public.maumau_pass(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  m := mm_check(p_id);
  if not (m.state->>'drew')::boolean then raise exception 'Erst ziehen'; end if;
  perform match_log(p_id, auth.uid(), 'pass');
  perform mm_advance(p_id, auth.uid(), 1);
end $$;

create or replace function public.maumau_timeout(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id for update;
  if m.state->>'phase' <> 'play' then return; end if;
  if (m.state->>'pending7')::int > 0 then
    perform mm_draw_cards(p_id, m.turn, (m.state->>'pending7')::int);
    update matches set state = state || jsonb_build_object('pending7', 0) where id = p_id;
  elsif not (m.state->>'drew')::boolean then
    perform mm_draw_cards(p_id, m.turn, 1);
  end if;
  perform mm_advance(p_id, m.turn, 1);
end $$;

create or replace function public.maumau_on_leave(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; nxt uuid;
begin
  select * into m from matches where id = p_id for update;
  nxt := case when m.turn = p_user then mm_next(p_id, p_user, 1) else m.turn end;
  update match_hidden h set data = jsonb_set(h.data, '{deck}', (h.data->'deck') || coalesce((select data->'hand' from match_private where match_id = p_id and user_id = p_user), '[]'))
    where match_id = p_id;
  update match_private set data = jsonb_build_object('hand', '[]'::jsonb) where match_id = p_id and user_id = p_user;
  update matches set state = state || jsonb_build_object('order', (select jsonb_agg(u) from jsonb_array_elements_text(state->'order') u where u <> p_user::text),
      'points', (state->'points') - p_user::text), turn = nxt, updated_at = now() where id = p_id;
  perform mm_sync_counts(p_id);
end $$;

do $$ declare f text; begin
  foreach f in array array['mm_draw_cards(uuid,uuid,int)','mm_sync_counts(uuid)','mm_next(uuid,uuid,int)','mm_deal(uuid,uuid)',
    'maumau_init(uuid)','mm_advance(uuid,uuid,int)','mm_round_end(uuid,uuid)','mm_check(uuid)','maumau_timeout(uuid)','maumau_on_leave(uuid,uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['maumau_play(uuid,int,int,boolean)','maumau_draw(uuid)','maumau_pass(uuid)','mm_suit(int)','mm_rank(int)','mm_points(int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
