-- Spielesaal-Designs im Shop: Kartenrücken, Flotte, Bierdeckel, Buchstaben-Kachel (Profil-Spalte gear)

alter table public.profiles add column if not exists gear jsonb not null default '{}'::jsonb;

alter table public.shop_items drop constraint if exists shop_items_kind_check;
alter table public.shop_items add constraint shop_items_kind_check check (kind in ('cup', 'dice', 'bg', 'feature', 'saal'));

insert into public.shop_items(id, kind, name, price, min_level, sort) values
  ('cards:classic', 'saal', 'Blau gestreift', 0, 1, 10),
  ('cards:kiez', 'saal', 'Kiez-Streifen', 400, 1, 11),
  ('cards:neon', 'saal', 'Neon-Rücken', 1500, 4, 12),
  ('cards:gold', 'saal', 'Goldrand', 4000, 9, 13),
  ('fleet:grau', 'saal', 'Marinegrau', 0, 1, 20),
  ('fleet:spree', 'saal', 'Spree-Dampfer', 500, 2, 21),
  ('fleet:rost', 'saal', 'Rostlaube', 1200, 4, 22),
  ('fleet:gold', 'saal', 'Goldene Flotte', 3500, 8, 23),
  ('deckel:classic', 'saal', 'Kneipendeckel', 0, 1, 30),
  ('deckel:kiez', 'saal', 'Blau-Weiß', 300, 1, 31),
  ('deckel:retro', 'saal', 'Retro-Kringel', 1000, 3, 32),
  ('deckel:gold', 'saal', 'Golddeckel', 3000, 7, 33),
  ('tiles:classic', 'saal', 'Goldkachel', 0, 1, 40),
  ('tiles:kreide', 'saal', 'Schultafel', 500, 2, 41),
  ('tiles:neon', 'saal', 'Leuchtreklame', 1200, 4, 42),
  ('tiles:gold', 'saal', 'Pokalkachel', 3000, 8, 43)
on conflict (id) do update set kind = excluded.kind, name = excluded.name, price = excluded.price,
  min_level = excluded.min_level, sort = excluded.sort;

-- Ausrüsten nur, was man besitzt – jetzt auch Spielesaal-Designs
create or replace function public.check_equip() returns trigger
language plpgsql security definer set search_path = public as $$
declare preset text; k text; v text;
begin
  if new.cup is distinct from old.cup and not owns(new.id, 'cup:' || new.cup) then
    raise exception 'Becher nicht freigeschaltet';
  end if;
  if new.background is distinct from old.background and not owns(new.id, 'bg:' || new.background) then
    raise exception 'Hintergrund nicht freigeschaltet';
  end if;
  if new.dice is distinct from old.dice then
    preset := nullif(new.dice->>'preset', '');
    if owns(new.id, 'feature:designer') then
      null; -- freie Gestaltung erlaubt
    elsif preset is null or not owns(new.id, 'dice:' || preset) then
      raise exception 'Würfel nicht freigeschaltet';
    else
      new.dice := jsonb_build_object('preset', preset); -- ohne Designer nur die Vorlage
    end if;
  end if;
  if new.gear is distinct from old.gear then
    if jsonb_typeof(new.gear) <> 'object' then raise exception 'Ungültig'; end if;
    for k, v in select key, value #>> '{}' from jsonb_each(new.gear) loop
      if k not in ('cards', 'fleet', 'deckel', 'tiles') then raise exception 'Unbekanntes Design'; end if;
      if v is null or not owns(new.id, k || ':' || v) then raise exception 'Design nicht freigeschaltet'; end if;
    end loop;
  end if;
  return new;
end $$;

grant update (cup, dice, background, gear) on public.profiles to authenticated;
