-- Gehaltene Würfel dürfen sich NIE verändern: Würfelpoker (Spieler + Bank), Kniffel, 6er-Kniffel, Nebenbei-Kniffel, Schocken
\set QUIET on
reset role;
insert into auth.users(id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-00000000d1ce', 'hw@x', '{"username":"Haltewurf"}');
update profiles set coins = 1000000 where id = '00000000-0000-0000-0000-00000000d1ce';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000d1ce', false);
create function t_kept(a jsonb, b jsonb, h jsonb) returns boolean language sql as $$
  select jsonb_array_length(a) = jsonb_array_length(b) and jsonb_array_length(a) = jsonb_array_length(h)
    and not exists (select 1 from generate_series(0, jsonb_array_length(h) - 1) i where (h->>i)::boolean and a->i is distinct from b->i) $$;
do $$
declare r jsonb; f jsonb; h boolean[]; n int; changed int := 0; g games; g2 games; u uuid := auth.uid(); mm uuid; a jsonb; b jsonb; v text; ap game_players; ap2 game_players;
begin
  -- Würfelpoker: alle 32 Halte-Kombinationen, je zehnmal
  for n in 0..319 loop
    h := array(select (n % 32) >> i & 1 = 1 from generate_series(0, 4) i);
    r := dp_start(1); f := dp_finish((r->>'id')::uuid, h);
    if not t_kept(r->'dice', f->'dice', to_jsonb(h)) then raise exception 'Würfelpoker: % → % gehalten %', r->'dice', f->'dice', h; end if;
    if not t_kept(f->'dealer'->'first', f->'dealer'->'dice', f->'dealer'->'held') then raise exception 'Bank: %', f->'dealer'; end if;
    if f->'dice' <> r->'dice' then changed := changed + 1; end if;
    r := dp_start(1); f := dp_finish((r->>'id')::uuid, null);
    if f->'dice' <> r->'dice' then raise exception 'Stehen verändert Würfel'; end if;
  end loop;
  perform t_assert(changed > 200, 'losgelassene Würfel rollen wirklich');
  -- Kniffel (5 und 6 Würfel)
  foreach v in array array['{}', '{"variant":"six","v":5}'] loop
    for n in 1..60 loop
      insert into games(mode, status, rules, created_by, current_player, round, roll_no, dice, held, max_players)
        values ('solo', 'playing', v::jsonb, u, u, 1, 0, array_fill(0, array[kniffel_dice(v::jsonb)]), array_fill(false, array[kniffel_dice(v::jsonb)]), 2) returning * into g;
      insert into game_players(game_id, user_id, seat) values (g.id, u, 0);
      g := roll_dice(g.id, null);
      h := array(select random() < 0.5 from generate_series(1, kniffel_dice(v::jsonb))); h[1 + n % 5] := false;
      g2 := roll_dice(g.id, h);
      if not t_kept(to_jsonb(g.dice), to_jsonb(g2.dice), to_jsonb(h)) then raise exception 'Kniffel: % → % gehalten %', g.dice, g2.dice, h; end if;
      delete from games where id = g.id;
    end loop;
  end loop;
  -- Schocken
  for n in 1..60 loop
    mm := match_create('schocken', 'bot', '{}', null, 2); update matches set turn = u, state = jsonb_set(state, '{round,order}', jsonb_build_array(u, (select user_id from match_players where match_id = mm and is_bot))) where id = mm;
    perform schocken_roll(mm, null); select state->'round'->'dice' into a from matches where id = mm;
    h := array[n % 2 = 0, n % 3 = 0, false]; perform schocken_roll(mm, h); select state->'round'->'dice' into b from matches where id = mm;
    if not t_kept(a, b, to_jsonb(h)) then raise exception 'Schocken: % → %', a, b; end if;
    delete from matches where id = mm;
  end loop;
end $$;
select t_assert(array(select dp_win(b) from unnest('{1,2,20,100,10000}'::int[]) b) = '{2,3,39,197,19700}', 'Würfelpoker zahlt 1,97×');
select t_assert(not has_function_privilege('authenticated', 'public.dp_win(int)', 'execute'), 'dp_win nur intern');
select t_assert(not has_function_privilege('authenticated', 'public.dp_reroll(int[],boolean[])', 'execute'), 'dp_reroll nur intern');
