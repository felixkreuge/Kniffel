-- Shop: viel mehr Designs für alle Spiele, Sölden-Edition in jeder Kategorie, neu: Würfeltisch („felt“) für Kniffel

insert into public.shop_items(id, kind, name, price, min_level, sort) values
  -- 🏔️ Sölden-Edition: für alle bezahlbar, ohne Level
  ('cup:soelden', 'cup', 'Sölden', 300, 1, 0),
  ('dice:soelden', 'dice', 'Sölden', 300, 1, 0),
  ('bg:soelden', 'bg', 'Sölden', 300, 1, 0),
  ('felt:soelden', 'saal', 'Sölden-Piste', 300, 1, 0),
  ('cards:soelden', 'saal', 'Sölden', 300, 1, 9),
  ('fleet:soelden', 'saal', 'Sölden-Flotte', 300, 1, 19),
  ('deckel:soelden', 'saal', 'Sölden', 300, 1, 29),
  ('tiles:soelden', 'saal', 'Sölden', 300, 1, 39),
  -- Becher
  ('cup:huette', 'cup', 'Almhütte', 300, 1, 10),
  ('cup:karo', 'cup', 'Hüttengaudi', 400, 1, 11),
  ('cup:mass', 'cup', 'Frisch gezapft', 500, 1, 12),
  ('cup:melone', 'cup', 'Melone', 500, 1, 13),
  ('cup:flamingo', 'cup', 'Flamingo', 700, 2, 14),
  ('cup:karibik', 'cup', 'Karibik', 800, 2, 15),
  ('cup:zebra', 'cup', 'Zebra', 800, 2, 16),
  ('cup:camo', 'cup', 'Tarnfleck', 900, 3, 17),
  ('cup:pirat', 'cup', 'Pirat', 1200, 3, 18),
  ('cup:regenbogen', 'cup', 'Regenbogen', 1500, 4, 19),
  ('cup:lava', 'cup', 'Lava', 1800, 5, 20),
  ('cup:disco', 'cup', 'Discokugel', 2500, 7, 21),
  ('cup:nordlicht', 'cup', 'Nordlicht', 3000, 8, 22),
  -- Würfel
  ('dice:gletscher', 'dice', 'Gletscher', 300, 1, 12),
  ('dice:mandarine', 'dice', 'Mandarine', 300, 1, 13),
  ('dice:flamingo', 'dice', 'Flamingo', 400, 1, 14),
  ('dice:karibik', 'dice', 'Karibik', 500, 2, 15),
  ('dice:holz', 'dice', 'Eiche', 500, 2, 16),
  ('dice:lila', 'dice', 'Lila Laune', 600, 2, 17),
  ('dice:smaragd', 'dice', 'Smaragd', 900, 3, 18),
  ('dice:pirat', 'dice', 'Pirat', 1000, 3, 19),
  ('dice:melone', 'dice', 'Melone', 1200, 4, 20),
  ('dice:lava', 'dice', 'Lava', 1800, 5, 21),
  ('dice:mitternacht', 'dice', 'Mitternacht', 2500, 7, 22),
  ('dice:nordlicht', 'dice', 'Nordlicht', 3000, 8, 23),
  -- App-Hintergründe, viele davon hell
  ('bg:himmel', 'bg', 'Sommerhimmel', 300, 1, 8),
  ('bg:schnee', 'bg', 'Pulverschnee', 400, 1, 9),
  ('bg:karibik', 'bg', 'Karibik', 500, 1, 10),
  ('bg:mandarine', 'bg', 'Mandarine', 600, 2, 11),
  ('bg:minze', 'bg', 'Frische Minze', 600, 2, 12),
  ('bg:zucker', 'bg', 'Zuckerwatte', 800, 2, 13),
  ('bg:lavendel', 'bg', 'Lavendel', 800, 3, 14),
  ('bg:gluehen', 'bg', 'Alpenglühen', 1000, 3, 15),
  ('bg:huette', 'bg', 'Hüttenabend', 1200, 4, 16),
  ('bg:kirsche', 'bg', 'Kirsche', 1200, 4, 17),
  ('bg:nordlicht', 'bg', 'Nordlicht', 3000, 7, 18),
  -- Kniffel: Würfeltisch
  ('felt:classic', 'saal', 'Wie die App', 0, 1, 1),
  ('felt:gruen', 'saal', 'Kartentisch', 300, 1, 2),
  ('felt:stammtisch', 'saal', 'Stammtisch', 400, 1, 3),
  ('felt:rot', 'saal', 'Roter Samt', 500, 2, 4),
  ('felt:meer', 'saal', 'Lagune', 600, 2, 5),
  ('felt:lila', 'saal', 'Lila Lounge', 800, 3, 6),
  ('felt:flamingo', 'saal', 'Flamingo', 800, 3, 7),
  ('felt:neon', 'saal', 'Neon', 1500, 4, 8),
  ('felt:gold', 'saal', 'Goldtisch', 4000, 9, 9),
  -- Mau-Mau
  ('cards:karo', 'saal', 'Hüttenkaro', 300, 1, 14),
  ('cards:wald', 'saal', 'Tannenwald', 500, 2, 15),
  ('cards:flamingo', 'saal', 'Flamingo', 600, 2, 16),
  ('cards:karibik', 'saal', 'Karibik', 800, 3, 17),
  ('cards:royal', 'saal', 'Royal', 1200, 4, 18),
  ('cards:galaxy', 'saal', 'Galaxie', 2500, 6, 19),
  -- Schiffe versenken
  ('fleet:weiss', 'saal', 'Traumschiff', 400, 1, 24),
  ('fleet:rot', 'saal', 'Feuerrot', 500, 1, 25),
  ('fleet:retter', 'saal', 'Seenotretter', 600, 2, 26),
  ('fleet:karibik', 'saal', 'Karibik', 800, 3, 27),
  ('fleet:camo', 'saal', 'Tarnfleck', 900, 3, 28),
  ('fleet:flamingo', 'saal', 'Flamingo', 1000, 4, 28),
  ('fleet:lila', 'saal', 'Lila Blitz', 1500, 5, 28),
  ('fleet:pirat', 'saal', 'Schwarze Piraten', 2500, 6, 28),
  -- Schocken
  ('deckel:karo', 'saal', 'Hüttenkaro', 300, 1, 34),
  ('deckel:holz', 'saal', 'Baumscheibe', 400, 1, 35),
  ('deckel:melone', 'saal', 'Melone', 600, 2, 36),
  ('deckel:orange', 'saal', 'Orangenscheibe', 600, 2, 37),
  ('deckel:neon', 'saal', 'Neonring', 1500, 4, 38),
  -- Stadt-Land-Fluss
  ('tiles:holz', 'saal', 'Holzschild', 300, 1, 44),
  ('tiles:eis', 'saal', 'Eisblock', 500, 2, 45),
  ('tiles:flamingo', 'saal', 'Flamingo', 600, 2, 46),
  ('tiles:karibik', 'saal', 'Karibik', 800, 3, 47),
  ('tiles:lava', 'saal', 'Lava', 1500, 5, 48)
on conflict (id) do update set kind = excluded.kind, name = excluded.name, price = excluded.price,
  min_level = excluded.min_level, sort = excluded.sort;

-- Ausrüsten nur, was man besitzt – jetzt auch der Würfeltisch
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
      if k not in ('cards', 'fleet', 'deckel', 'tiles', 'felt') then raise exception 'Unbekanntes Design'; end if;
      if v is null or not owns(new.id, k || ':' || v) then raise exception 'Design nicht freigeschaltet'; end if;
    end loop;
  end if;
  return new;
end $$;
