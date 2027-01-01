-- Schocken: Bots warten, bis der vorige Wurf lange genug zu sehen war
create or replace function public.match_bot_step(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare m matches; acted boolean; caller text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  select * into m from matches where id = p_id for update;
  if not found or m.status <> 'playing' or not exists (select 1 from match_players where match_id = p_id and is_bot and not forfeited) then return 'idle'; end if;
  if auth.uid() is not null and not exists (select 1 from match_players where match_id = p_id and user_id = auth.uid()) then
    raise exception 'Nicht dein Spiel';
  end if;
  -- Bots nicht hetzen. Schocken: erst soll jeder den letzten Wurf gesehen haben (src/pages/match/paced.ts)
  if m.updated_at > clock_timestamp() - make_interval(secs => case when m.game <> 'schocken' then 0.65
      when coalesce((m.state->'round'->>'rollNo')::int, 0) > 0 then 1.5 else 2.6 end) then return 'wait'; end if;
  begin
    execute format('select %I($1)', m.game || '_bot_move') into acted using p_id;
  exception when others then
    -- Bot hat sich verrannt: wie bei abgelaufener Zeit automatisch ziehen
    perform set_config('request.jwt.claim.sub', caller, true);
    raise warning 'Bot-Zug % fehlgeschlagen: %', m.game, sqlerrm;
    execute format('select %I($1)', m.game || '_timeout') using p_id;
    acted := true;
  end;
  perform set_config('request.jwt.claim.sub', caller, true);
  return case when acted then 'acted' else 'idle' end;
end $$;

-- Ergebnis merkt sich, was beim letzten Wurf rausgelegt war (nur für die Anzeige)
create or replace function public.schocken_finish_turn(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; r jsonb; u text; h jsonb; nidx int;
begin
  select * into m from matches where id = p_id for update;
  r := m.state->'round'; u := r->'order'->>((r->>'idx')::int);
  h := schocken_hand(array[(r->'dice'->>0)::int, (r->'dice'->>1)::int, (r->'dice'->>2)::int]);
  r := jsonb_set(r, array['results', u], h || jsonb_build_object('dice', r->'dice', 'rolls', r->'rollNo', 'held', r->'held'));
  perform match_log(p_id, u::uuid, 'stand', h || jsonb_build_object('dice', r->'dice', 'rolls', r->'rollNo'));
  if (r->>'idx')::int = 0 then r := jsonb_set(r, '{maxRolls}', r->'rollNo'); end if;
  nidx := (r->>'idx')::int + 1;
  if nidx >= jsonb_array_length(r->'order') then
    update matches set state = jsonb_set(state, '{round}', r) where id = p_id;
    perform schocken_settle(p_id);
    perform match_log(p_id, null, 'round', (select (state->'last') - 'results'::text from matches where id = p_id));
    return;
  end if;
  r := r || jsonb_build_object('idx', nidx, 'dice', '[0,0,0]'::jsonb, 'held', '[false,false,false]'::jsonb, 'rollNo', 0, 'mustRoll', false);
  update matches set state = jsonb_set(state, '{round}', r), turn = (r->'order'->>nidx)::uuid,
    deadline = case when mode = 'live' then now() + interval '45 seconds' end, updated_at = now() where id = p_id;
end $$;
