-- Würfelpoker: Gehaltene Würfel bleiben an ihrem Platz liegen. Bisher rutschten sie beim Nachwürfeln nach vorne,
-- das sah aus, als hätten sie sich verändert (gewertet wurde richtig). Gilt genauso für die Bank.
create or replace function public.dp_reroll(d int[], h boolean[]) returns int[]
language plpgsql volatile set search_path = public as $$
declare r int[] := d;
begin
  for i in 1..5 loop if not coalesce(h[i], false) then r[i] := 1 + floor(random() * 6)::int; end if; end loop;
  return r;
end $$;

create or replace function public.dp_dealer() returns jsonb
language plpgsql volatile set search_path = public as $$
declare d int[] := dp_roll(null); first int[]; c int[] := '{0,0,0,0,0,0}'; v int; best int := 0; h boolean[] := '{t,t,t,t,t}'; rk jsonb;
begin
  first := d;
  rk := dp_rank(d);
  if (rk->>'cat')::int not in (4, 5, 7) then
    foreach v in array d loop c[v] := c[v] + 1; end loop;
    for v in 1..6 loop if c[v] > coalesce(c[best], 0) or (c[v] = c[best] and c[v] > 1) then best := v; end if; end loop;
    for i in 1..5 loop h[i] := c[best] >= 2 and (d[i] = best or (c[d[i]] >= 2 and (rk->>'cat')::int = 2)); end loop;
    d := dp_reroll(d, h);
  end if;
  return jsonb_build_object('first', to_jsonb(first), 'held', to_jsonb(h), 'dice', to_jsonb(d), 'rank', dp_rank(d));
end $$;

create or replace function public.dp_finish(p_id uuid, p_held boolean[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s casino_sessions; d int[]; me_r jsonb; dl jsonb; payout int; res text; bal int;
begin
  select * into s from casino_sessions where id = p_id and user_id = coalesce(auth.uid(), user_id) and game = 'dicepoker' for update;
  if not found or s.status <> 'open' then raise exception 'Runde nicht offen'; end if;
  select array_agg(x::int order by o) into d from jsonb_array_elements_text(s.state->'dice') with ordinality t(x, o);
  if p_held is not null then
    if coalesce(array_length(p_held, 1), 0) <> 5 then raise exception 'Ungültig'; end if;
    d := dp_reroll(d, p_held);
  end if;
  me_r := dp_rank(d);
  dl := dp_dealer();
  if (me_r->>'score')::int > (dl->'rank'->>'score')::int then res := 'win'; payout := s.bet * 2;
  elsif (me_r->>'score')::int = (dl->'rank'->>'score')::int then res := 'push'; payout := s.bet;
  else res := 'lose'; payout := 0; end if;
  update casino_sessions set status = 'done', updated_at = now(),
    state = state || jsonb_build_object('held', to_jsonb(p_held), 'final', to_jsonb(d), 'dealer', dl, 'result', res) where id = s.id;
  bal := cas_pay(s.user_id, 'dicepoker', s.bet, payout, jsonb_build_object('result', res));
  return jsonb_build_object('dice', to_jsonb(d), 'rank', me_r, 'dealer', dl, 'result', res, 'payout', payout, 'coins', bal);
end $$;
revoke all on function public.dp_reroll(int[], boolean[]) from public, anon, authenticated;
revoke all on function public.dp_dealer() from public, anon, authenticated;
revoke all on function public.dp_finish(uuid, boolean[]) from public, anon;
grant execute on function public.dp_finish(uuid, boolean[]) to authenticated;
