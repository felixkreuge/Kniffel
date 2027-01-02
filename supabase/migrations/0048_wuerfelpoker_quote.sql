-- Würfelpoker: Gewinn zahlt 1,97× statt 2×, damit die Bank auf Dauer leicht vorne liegt.
-- Abgerundet wie überall im Casino, aber ein Gewinn bringt immer mindestens 1 Coin (sonst gäbe es bei Einsatz 1 nichts).

create or replace function public.dp_win(p_bet int) returns int
language sql immutable set search_path = public as $$
  select greatest(p_bet + 1, floor(p_bet * 1.97)::int)
$$;
revoke all on function public.dp_win(int) from public, anon, authenticated;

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
  if (me_r->>'score')::int > (dl->'rank'->>'score')::int then res := 'win'; payout := dp_win(s.bet);
  elsif (me_r->>'score')::int = (dl->'rank'->>'score')::int then res := 'push'; payout := s.bet;
  else res := 'lose'; payout := 0; end if;
  update casino_sessions set status = 'done', updated_at = now(),
    state = state || jsonb_build_object('held', to_jsonb(p_held), 'final', to_jsonb(d), 'dealer', dl, 'result', res) where id = s.id;
  bal := cas_pay(s.user_id, 'dicepoker', s.bet, payout, jsonb_build_object('result', res));
  return jsonb_build_object('dice', to_jsonb(d), 'rank', me_r, 'dealer', dl, 'result', res, 'payout', payout, 'coins', bal);
end $$;
