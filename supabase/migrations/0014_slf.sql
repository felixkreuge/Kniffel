-- ✍️ Stadt-Land-Fluss

create or replace function public.slf_norm(t text) returns text
language sql immutable as $$
  select regexp_replace(replace(replace(replace(replace(lower(translate(trim(coalesce(t, '')), 'ÄÖÜ', 'äöü')), 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss'), '[^a-z0-9]', '', 'g')
$$;

-- Anfangsbuchstabe (Umlaute zählen zum Grundbuchstaben)
create or replace function public.slf_first(t text) returns text
language sql immutable as $$
  select lower(translate(left(trim(coalesce(t, '')), 1), 'ÄÖÜäöü', 'AOUaou'))
$$;

create or replace function public.slf_new_round(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; letter text; used jsonb;
begin
  select * into m from matches where id = p_id for update;
  used := coalesce(m.state->'used', '[]'::jsonb);
  select l into letter from unnest(string_to_array('A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,R,S,T,U,V,W,Z', ',')) l
    where not used ? l order by random() limit 1;
  update matches set state = state || jsonb_build_object('round', coalesce((state->>'round')::int, 0) + 1, 'letter', letter,
      'used', used || to_jsonb(letter), 'phase', 'answer', 'done', '{}'::jsonb, 'stopper', null, 'reveal', null, 'votes', '{}'::jsonb, 'ready', '{}'::jsonb),
    deadline = case when mode = 'live' then now() + make_interval(secs => (settings->>'time')::int) end, turn = null, updated_at = now()
  where id = p_id;
  update match_private set data = jsonb_build_object('answers', '{}'::jsonb, 'started', null) where match_id = p_id;
end $$;

create or replace function public.slf_init(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cats jsonb;
begin
  select coalesce(settings->'cats', '["Stadt","Land","Fluss","Name","Tier","Beruf"]') into cats from matches where id = p_id;
  if jsonb_array_length(cats) < 3 then cats := '["Stadt","Land","Fluss","Name","Tier","Beruf"]'; end if;
  update matches set settings = jsonb_build_object('cats', (select jsonb_agg(c) from (select c from jsonb_array_elements_text(cats) c limit 8) x),
      'rounds', least(10, greatest(3, coalesce((settings->>'rounds')::int, 5))),
      'time', case when (settings->>'time')::int in (60, 90, 120) then (settings->>'time')::int else 90 end),
    state = jsonb_build_object('round', 0, 'used', '[]'::jsonb, 'totals', (select jsonb_object_agg(user_id::text, 0) from match_players where match_id = p_id),
      'history', '[]'::jsonb, 'progress', 0)
  where id = p_id;
  perform slf_new_round(p_id);
end $$;

-- Aufdecken
create or replace function public.slf_reveal(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update matches set state = state || jsonb_build_object('phase', 'review',
      'reveal', (select coalesce(jsonb_object_agg(pr.user_id::text, coalesce(pr.data->'answers', '{}')), '{}')
                 from match_private pr join match_players mp on mp.match_id = pr.match_id and mp.user_id = pr.user_id
                 where pr.match_id = p_id and not mp.forfeited)),
    deadline = case when mode = 'live' then now() + interval '60 seconds' end, updated_at = now()
  where id = p_id;
end $$;

-- Punkte vergeben, nächste Runde oder Ende
create or replace function public.slf_score(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; cat text; u text; ans text; n int; valid jsonb; pts jsonb := '{}'; totals jsonb; cnt int; dup int; p int; votes int; best int; winners uuid[];
  letter text;
begin
  select * into m from matches where id = p_id for update;
  select count(*) into n from match_players where match_id = p_id and not forfeited;
  totals := m.state->'totals'; letter := lower(m.state->>'letter');
  for u in select key from jsonb_each(m.state->'reveal') loop pts := pts || jsonb_build_object(u, '{}'::jsonb); end loop;
  for cat in select jsonb_array_elements_text(m.settings->'cats') loop
    -- gültige Antworten dieser Kategorie: richtiger Buchstabe, nicht leer, keine Mehrheit dagegen
    valid := '{}';
    for u, ans in select key, value->>cat from jsonb_each(m.state->'reveal') loop
      votes := coalesce(jsonb_array_length(m.state->'votes'->u->cat), 0);
      if slf_norm(ans) <> '' and slf_first(ans) = letter and votes * 2 <= (n - 1) and not (n = 2 and votes = 1) then
        valid := valid || jsonb_build_object(u, slf_norm(ans));
      end if;
    end loop;
    select count(*) into cnt from jsonb_object_keys(valid);
    for u in select key from jsonb_each(m.state->'reveal') loop
      if valid ? u then
        select count(*) into dup from jsonb_each_text(valid) where key <> u and value = valid->>u;
        p := case when cnt = 1 then 20 when dup > 0 then 5 else 10 end;
      else p := 0; end if;
      pts := jsonb_set(pts, array[u, cat], to_jsonb(p));
      totals := jsonb_set(totals, array[u], to_jsonb(coalesce((totals->>u)::int, 0) + p));
      if p = 20 then
        update match_players set public = public || jsonb_build_object('twenty', coalesce((public->>'twenty')::int, 0) + 1) where match_id = p_id and user_id = u::uuid;
      end if;
    end loop;
  end loop;
  update matches set state = state || jsonb_build_object('totals', totals, 'phase', 'scored',
      'history', (state->'history') || jsonb_build_object('round', state->'round', 'letter', state->'letter', 'answers', state->'reveal', 'points', pts, 'votes', state->'votes'),
      'progress', coalesce((state->>'progress')::int, 0) + 10)
  where id = p_id returning * into m;
  update match_players mp set score = coalesce((totals->>mp.user_id::text)::int, 0) where match_id = p_id;
  if (m.state->>'round')::int >= (m.settings->>'rounds')::int then
    select max(value::int) into best from jsonb_each_text(totals) t join match_players mp on mp.match_id = p_id and mp.user_id = t.key::uuid and not mp.forfeited;
    select array_agg(key::uuid) into winners from jsonb_each_text(totals) t join match_players mp on mp.match_id = p_id and mp.user_id = t.key::uuid and not mp.forfeited where value::int = best;
    perform match_finish(p_id, winners);
    return;
  end if;
  perform slf_new_round(p_id);
end $$;

-- Antworten speichern (auch Zwischenstand); done = „Fertig/Stopp!“
create or replace function public.slf_save(p_id uuid, p_answers jsonb, p_done boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; clean jsonb := '{}'; cat text; started timestamptz; done jsonb; n_done int; n int;
begin
  select * into m from matches where id = p_id and game = 'slf' for update;
  if not found or m.status <> 'playing' or m.state->>'phase' <> 'answer' then raise exception 'Gerade keine Antworten möglich'; end if;
  if not exists (select 1 from match_players where match_id = p_id and user_id = me and not forfeited) then raise exception 'Nicht dein Spiel'; end if;
  if m.state->'done' ? me::text then raise exception 'Du bist schon fertig'; end if;
  -- Nebenbei: eigene Uhr (mit 15 s Kulanz)
  select (data->>'started')::timestamptz into started from match_private where match_id = p_id and user_id = me;
  if m.mode = 'async' then
    if started is null then started := now(); end if;
    if now() > started + make_interval(secs => (m.settings->>'time')::int + 15) then p_done := true; p_answers := null; end if;
  end if;
  for cat in select jsonb_array_elements_text(m.settings->'cats') loop
    clean := clean || jsonb_build_object(cat, left(trim(coalesce(p_answers->>cat, (select data->'answers'->>cat from match_private where match_id = p_id and user_id = me), '')), 40));
  end loop;
  update match_private set data = jsonb_build_object('answers', clean, 'started', started) where match_id = p_id and user_id = me;
  if p_done then
    perform match_log(p_id, me, case when m.state->>'stopper' is null then 'stop' else 'submit' end,
      jsonb_build_object('round', m.state->'round', 'letter', m.state->'letter', 'answers', clean));
    done := (m.state->'done') || jsonb_build_object(me::text, true);
    update matches set state = state || jsonb_build_object('done', done, 'stopper', case when state->>'stopper' is null then to_jsonb(me::text) else state->'stopper' end),
      deadline = case when mode = 'live' then least(deadline, now() + interval '10 seconds') end, updated_at = now()
    where id = p_id;
    select count(*) into n_done from jsonb_object_keys(done) k join match_players mp on mp.match_id = p_id and mp.user_id = k::uuid and not mp.forfeited;
    select count(*) into n from match_players where match_id = p_id and not forfeited;
    if n_done >= n then perform slf_reveal(p_id); end if;
  end if;
end $$;

-- Nebenbei: Uhr starten, sobald man die Runde öffnet
create or replace function public.slf_begin(p_id uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); st timestamptz;
begin
  update match_private set data = jsonb_set(data, '{started}', to_jsonb(now()))
    where match_id = p_id and user_id = me and data->>'started' is null;
  select (data->>'started')::timestamptz into st from match_private where match_id = p_id and user_id = me;
  return st;
end $$;

create or replace function public.slf_vote(p_id uuid, p_target uuid, p_cat text, p_bad boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; cur jsonb;
begin
  select * into m from matches where id = p_id and game = 'slf' for update;
  if not found or m.state->>'phase' <> 'review' then raise exception 'Abstimmen gerade nicht möglich'; end if;
  if p_target = me then raise exception 'Eigene Antworten kannst du nicht anzweifeln'; end if;
  if not exists (select 1 from match_players where match_id = p_id and user_id = me) then raise exception 'Nicht dein Spiel'; end if;
  cur := coalesce(m.state->'votes'->p_target::text->p_cat, '[]'::jsonb) - me::text;
  if p_bad then cur := cur || to_jsonb(me::text); end if;
  perform match_log(p_id, me, 'vote', jsonb_build_object('target', p_target, 'cat', p_cat, 'bad', p_bad));
  update matches set state = jsonb_set(state, '{votes}',
      coalesce(state->'votes', '{}') || jsonb_build_object(p_target::text, coalesce(state->'votes'->p_target::text, '{}') || jsonb_build_object(p_cat, cur))),
    updated_at = now() where id = p_id;
end $$;

create or replace function public.slf_ready(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches; ready jsonb; n int; n_ready int;
begin
  select * into m from matches where id = p_id and game = 'slf' for update;
  if not found or m.state->>'phase' <> 'review' then raise exception 'Gerade nicht möglich'; end if;
  ready := coalesce(m.state->'ready', '{}') || jsonb_build_object(me::text, true);
  update matches set state = jsonb_set(state, '{ready}', ready), updated_at = now() where id = p_id;
  select count(*) into n_ready from jsonb_object_keys(ready) k join match_players mp on mp.match_id = p_id and mp.user_id = k::uuid and not mp.forfeited;
  select count(*) into n from match_players where match_id = p_id and not forfeited;
  if n_ready >= n then perform slf_score(p_id); end if;
end $$;

create or replace function public.slf_timeout(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_id for update;
  if m.state->>'phase' = 'answer' then perform slf_reveal(p_id);
  elsif m.state->>'phase' = 'review' then perform slf_score(p_id); end if;
end $$;

create or replace function public.slf_on_leave(p_id uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; n int; k int;
begin
  select * into m from matches where id = p_id for update;
  select count(*) into n from match_players where match_id = p_id and not forfeited;
  if m.state->>'phase' = 'answer' then
    select count(*) into k from jsonb_object_keys(m.state->'done') x join match_players mp on mp.match_id = p_id and mp.user_id = x::uuid and not mp.forfeited;
    if k >= n then perform slf_reveal(p_id); end if;
  elsif m.state->>'phase' = 'review' then
    select count(*) into k from jsonb_object_keys(m.state->'ready') x join match_players mp on mp.match_id = p_id and mp.user_id = x::uuid and not mp.forfeited;
    if k >= n then perform slf_score(p_id); end if;
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['slf_new_round(uuid)','slf_init(uuid)','slf_reveal(uuid)','slf_score(uuid)','slf_timeout(uuid)','slf_on_leave(uuid,uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['slf_save(uuid,jsonb,boolean)','slf_begin(uuid)','slf_vote(uuid,uuid,text,boolean)','slf_ready(uuid)','slf_norm(text)','slf_first(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
