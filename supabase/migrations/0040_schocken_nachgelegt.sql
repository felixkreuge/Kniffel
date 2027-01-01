-- Schocken: Nachgelegt ist besser. Gleicher Wurf mit gleich vielen Würfen → der Spätere gewinnt, der Vorleger steht schlechter da.
-- Weniger Würfe schlägt weiterhin mehr Würfe. Spiegel: settle in src/games/schocken/rules.ts
create or replace function public.schocken_settle(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; r jsonb; ord jsonb; i int; u text; res jsonb; best text; worst text; bs int; ws int; amount int; v_pot int; dk jsonb; give int;
  active jsonb; half_loser text; losers jsonb; players uuid[]; loser uuid; winners uuid[];
begin
  select * into m from matches where id = p_id for update;
  r := m.state->'round'; ord := r->'order';
  -- bester / schlechtester Wurf (Gleichstand: weniger Würfe gewinnt, dann wer nachgelegt hat)
  for i in 0..jsonb_array_length(ord) - 1 loop
    u := ord->>i; res := r->'results'->u;
    if best is null or (res->>'score')::int > bs
       or ((res->>'score')::int = bs and (res->>'rolls')::int <= (r->'results'->best->>'rolls')::int) then
      best := u; bs := (res->>'score')::int;
    end if;
    if worst is null or (res->>'score')::int < ws
       or ((res->>'score')::int = ws and (res->>'rolls')::int > (r->'results'->worst->>'rolls')::int) then
      worst := u; ws := (res->>'score')::int;
    end if;
  end loop;
  amount := (r->'results'->best->>'deckel')::int;
  v_pot := (m.state->>'pot')::int; dk := m.state->'deckel'; active := m.state->'active';
  if amount = 13 then -- Schock aus: Verlierer bekommt alles
    select jsonb_object_agg(k, case when k = worst then 13 else 0 end) into dk from jsonb_object_keys(dk) k;
    v_pot := 0; give := 13;
  elsif v_pot > 0 then
    give := least(amount, v_pot); v_pot := v_pot - give;
    dk := jsonb_set(dk, array[worst], to_jsonb((dk->>worst)::int + give));
  else
    give := least(amount, (dk->>best)::int);
    dk := jsonb_set(dk, array[best], to_jsonb((dk->>best)::int - give));
    dk := jsonb_set(dk, array[worst], to_jsonb((dk->>worst)::int + give));
  end if;
  update match_players set public = public || jsonb_build_object('lost', coalesce((public->>'lost')::int, 0) + 1)
    where match_id = p_id and user_id = worst::uuid;
  update match_players set public = public || jsonb_build_object(
      'schockaus', coalesce((public->>'schockaus')::int, 0) + case when (r->'results'->best->>'name') = 'Schock aus' then 1 else 0 end,
      'jule', coalesce((public->>'jule')::int, 0) + case when (r->'results'->best->>'name') = 'Jule' then 1 else 0 end)
    where match_id = p_id and user_id = best::uuid;
  -- Ohne Deckel in der Mitte: wer keine Deckel hat, ist raus (sicher)
  if v_pot = 0 then
    select coalesce(jsonb_agg(a), '[]'::jsonb) into active from jsonb_array_elements_text(active) a where (dk->>a)::int > 0;
  end if;
  update matches set state = state || jsonb_build_object('pot', v_pot, 'deckel', dk, 'active', active, 'progress', coalesce((state->>'progress')::int, 0) + 1,
      'last', jsonb_build_object('winner', best, 'loser', worst, 'amount', give, 'hand', r->'results'->best->'name', 'results', r->'results'))
  where id = p_id returning * into m;
  update match_players p set score = coalesce((dk->>p.user_id::text)::int, 0) where match_id = p_id;

  -- Halbzeit verloren?
  if v_pot = 0 and jsonb_array_length(active) <= 1 then
    half_loser := coalesce(active->>0, worst);
    losers := (m.state->'halfLosers') || to_jsonb(half_loser);
    update matches set state = jsonb_set(state, '{halfLosers}', losers) where id = p_id;
    update match_players set public = public || jsonb_build_object('halves', coalesce((public->>'halves')::int, 0) + 1)
      where match_id = p_id and user_id = half_loser::uuid;
    select array_agg(user_id order by seat) into players from match_players where match_id = p_id and not forfeited;
    loser := null;
    if (m.settings->>'halves')::int = 1 or (m.state->>'half')::int = 3 then
      loser := half_loser::uuid;
    elsif (m.state->>'half')::int = 1 then
      perform schocken_new_half(p_id, players, half_loser::uuid, 2); return;
    elsif losers->>0 = losers->>1 then
      loser := half_loser::uuid;
    else -- Finale der beiden Halbzeit-Verlierer
      perform schocken_new_half(p_id, array[(losers->>0)::uuid, (losers->>1)::uuid], half_loser::uuid, 3); return;
    end if;
    select array_agg(user_id) into winners from match_players where match_id = p_id and not forfeited and user_id <> loser;
    update matches set state = state || jsonb_build_object('phase', 'over', 'loser', loser) where id = p_id;
    perform match_finish(p_id, winners);
    return;
  end if;
  perform schocken_new_round(p_id, case when active ? worst then worst::uuid else (active->>0)::uuid end);
end $$;

-- Bot: bleibt stehen, wenn er den besten Wurf nachgelegt hat
create or replace function public.schocken_bot_move(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare m matches; r jsonb; d int[]; lim int; sc int; best int; best_rolls int; n int; ones int; sixes int;
begin
  select * into m from matches where id = p_id;
  if m.state->'round' is null or not exists (select 1 from match_players where match_id = p_id and user_id = m.turn and is_bot) then return false; end if;
  r := m.state->'round'; lim := coalesce((r->>'maxRolls')::int, 3); n := (r->>'rollNo')::int;
  perform match_as(m.turn::text);
  if n = 0 or (r->>'mustRoll')::boolean then perform schocken_roll(p_id, null); return true; end if;
  d := array[(r->'dice'->>0)::int, (r->'dice'->>1)::int, (r->'dice'->>2)::int];
  sc := (schocken_hand(d)->>'score')::int;
  select (v->>'score')::int, (v->>'rolls')::int into best, best_rolls from jsonb_each(r->'results') t(k, v) order by 1 desc, 2 limit 1;
  ones := (select count(*) from unnest(d) x where x = 1); sixes := (select count(*) from unnest(d) x where x = 6);
  if sc >= 6000 or n >= lim or (best is not null and sc > best and n >= 2) or (sc = best and n <= best_rolls) or (best is null and n >= 2 and sc >= 8000) then
    perform schocken_stand(p_id);
  elsif sixes >= 2 and ones = 0 and coalesce((m.settings->>'flip6')::boolean, true) then
    perform schocken_flip(p_id);
  elsif ones = 3 then
    perform schocken_stand(p_id);
  else
    perform schocken_roll(p_id, array[d[1] = 1, d[2] = 1, d[3] = 1]);
  end if;
  return true;
end $$;
revoke all on function public.schocken_settle(uuid) from public, anon, authenticated;
revoke all on function public.schocken_bot_move(uuid) from public, anon, authenticated;
