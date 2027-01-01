-- Mehr Coins: Kniffel (5er) 50, nichts gestrichen 50 / 100 (Spiegel: src/lib/rewards.json)
create or replace function public.coin_rules() returns jsonb
language sql immutable set search_path = public as $$
  select '{"classic": {"play": 25, "win": 50, "more": 20, "draw": 20, "upper": 15, "full": 50, "kniffel": 50, "kniffel5": 0, "forfeit": 40, "xpPlay": 50, "xpWin": 150}, "six": {"play": 50, "win": 100, "more": 40, "draw": 40, "upper": 30, "full": 100, "kniffel": 75, "kniffel5": 25, "forfeit": 80, "xpPlay": 100, "xpWin": 300}}'::jsonb $$;
revoke all on function public.coin_rules() from public, anon;
