-- „Spannend bis zum Schluss“ für die ganze Runde: rules.secret = true. Schaltet nur, wer die Runde erstellt hat.

create or replace function public.kniffel_rules(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when p->>'variant' = 'six' then '{"variant":"six","extraBonus":false,"joker":false}'::jsonb
      || case when p->>'v' in ('2', '3', '4', '5') then jsonb_build_object('v', (p->>'v')::int) else '{}'::jsonb end
      || case when p->>'v' in ('4', '5') and coalesce((p->>'extraBonus')::boolean, false) then '{"extraBonus":true,"xb":75}'::jsonb else '{}'::jsonb end
    else jsonb_build_object(
      'extraBonus', coalesce((p->>'extraBonus')::boolean, true),
      'joker', coalesce((p->>'joker')::boolean, true))
      || case when p is null or p ? 'xb' then '{"xb":50}'::jsonb else '{}'::jsonb end end
    || case when p->'secret' = 'true' then '{"secret":true}'::jsonb else '{}'::jsonb end
$$;

create or replace function public.rules_secret(r jsonb, p_on boolean) returns jsonb
language sql immutable set search_path = public as $$ select case when p_on then r || '{"secret":true}' else r - 'secret' end $$;

create or replace function public.game_secret(p_game uuid, p_on boolean) returns games
language plpgsql security definer set search_path = public as $$
declare gr games;
begin
  select * into gr from games where id = p_game for update;
  if not found or auth.uid() is null or gr.created_by is distinct from auth.uid() then raise exception 'Das stellt ein, wer die Runde erstellt hat'; end if;
  if gr.status not in ('waiting', 'playing') or gr.mode = 'paper' then raise exception 'Das Spiel läuft nicht mehr'; end if;
  -- async_done raus: sonst meldet push_on_game „ist fertig“ noch einmal
  update games set rules = rules_secret(rules, coalesce(p_on, false)), updated_at = now(),
    last_move = case when last_move->>'type' = 'async_done' then null else last_move end
    where id = p_game returning * into gr;
  return gr;
end $$;

create or replace function public.zettel_secret(p_id uuid, p_on boolean) returns zettel
language plpgsql security definer set search_path = public as $$
declare z zettel;
begin
  select * into z from zettel where id = p_id for update;
  if not found or auth.uid() is null or z.owner is distinct from auth.uid() then raise exception 'Das stellt ein, wer den Zettel angelegt hat'; end if;
  if z.status <> 'open' then raise exception 'Zettel ist schon abgeschlossen'; end if;
  update zettel set rules = rules_secret(rules, coalesce(p_on, false)), rev = rev + 1, updated_at = now() where id = p_id returning * into z;
  return z;
end $$;

revoke all on function public.game_secret(uuid, boolean), public.zettel_secret(uuid, boolean) from public, anon;
grant execute on function public.game_secret(uuid, boolean), public.zettel_secret(uuid, boolean) to authenticated;
