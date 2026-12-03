-- Prüft einen SLF-Punkte-Vektor gegen slf_score: baut eine Wegwerf-Partie mit Spielern a, b, c, d
create or replace function public.t_slf_vec(v jsonb, i int) returns void language plpgsql set search_path = public as $$
declare g uuid; u text; ids jsonb := '{}'; uid uuid; k int := 0; reveal jsonb := '{}'; votes jsonb := '{}'; t text; c text; exp jsonb; got jsonb; inv jsonb := '{}';
begin
  for u in select jsonb_object_keys(v->'reveal') order by 1 loop
    k := k + 1;
    uid := ('00000000-0000-0000-0000-0000000005' || lpad((i * 10 + k)::text, 2, '0'))::uuid;
    insert into auth.users(id, email, raw_user_meta_data) values (uid, 'vec' || i || u || '@k.test', jsonb_build_object('username', 'vec' || i || u)) on conflict do nothing;
    ids := ids || jsonb_build_object(u, uid); inv := inv || jsonb_build_object(uid::text, u);
  end loop;
  insert into matches(game, created_by, settings, state, status) values ('slf', (ids->>'a')::uuid,
    jsonb_build_object('cats', v->'cats', 'rounds', 99, 'time', 90), '{}'::jsonb, 'playing') returning id into g;
  for u in select jsonb_object_keys(ids) loop
    insert into match_players(match_id, user_id, seat) values (g, (ids->>u)::uuid, 0);
    insert into match_private(match_id, user_id) values (g, (ids->>u)::uuid);
    reveal := reveal || jsonb_build_object(ids->>u, v->'reveal'->u);
  end loop;
  insert into match_hidden(match_id) values (g);
  for t in select jsonb_object_keys(coalesce(v->'votes', '{}')) loop
    votes := votes || jsonb_build_object(ids->>t, (select jsonb_object_agg(c2, (select jsonb_agg(ids->>x) from jsonb_array_elements_text(val) x))
      from jsonb_each(v->'votes'->t) e(c2, val)));
  end loop;
  update matches set state = jsonb_build_object('round', 1, 'letter', v->>'letter', 'used', '[]'::jsonb, 'phase', 'review', 'reveal', reveal, 'votes', votes,
    'totals', (select jsonb_object_agg(value, 0) from jsonb_each_text(ids)), 'history', '[]'::jsonb, 'progress', 0) where id = g;
  perform slf_score(g);
  select state->'history'->0->'points' into got from matches where id = g;
  -- zurück auf a/b/c/d abbilden
  select jsonb_object_agg(inv->>key, value) into got from jsonb_each(got);
  exp := v->'points';
  if got <> exp then raise exception 'SLF-Punkte-Vektor % falsch: erwartet %, SQL %', i, exp, got; end if;
end $$;
