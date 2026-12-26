-- 6er-Kniffel nach yatzy.com/de/regeln#six-dice: 6 Gleiche = Summe + 100 (statt fest 100).
-- Dazu drei eigene Felder: unter 10 und über 33 (je 40) und der normale Kniffel (5 Gleiche, 50). Jetzt 23 Felder.
create or replace function public.kniffel_cats(r jsonb) returns text[]
language sql immutable set search_path = public as $$
  select case when r->>'variant' = 'six' then array['ones','twos','threes','fours','fives','sixes',
      'onePair','twoPairs','threePairs','threeKind','fourKind','fiveKind','smallStraight','largeStraight','fullStraight',
      'fullHouse','villa','tower','chance','under10','over33','kniffel5','kniffel']
    else kniffel_categories() end
$$;

-- Spiegel von scoreForSix (src/lib/scoring.ts), gesichert über src/lib/vectors6.json
create or replace function public.kniffel6_score(d int[], cat text) returns int
language plpgsql immutable set search_path = public as $$
declare c int[] := array[0,0,0,0,0,0]; s int := 0; v int;
  p int[] := '{}'; k3 int[] := '{}'; k4 int := 0; k5 int := 0; k6 int := 0; o int;
begin
  if coalesce(array_length(d, 1), 0) <> 6 then return 0; end if;
  foreach v in array d loop
    if v is null or v < 1 or v > 6 then return 0; end if;
    c[v] := c[v] + 1; s := s + v;
  end loop;
  -- höchste Zahl zuerst
  for v in reverse 6..1 loop
    if c[v] >= 2 then p := p || v; end if;
    if c[v] >= 3 then k3 := k3 || v; end if;
    if c[v] >= 4 then k4 := v; end if;
    if c[v] >= 5 then k5 := v; end if;
    if c[v] = 6 then k6 := v; end if;
  end loop;
  case cat
    when 'ones' then return c[1];
    when 'twos' then return c[2] * 2;
    when 'threes' then return c[3] * 3;
    when 'fours' then return c[4] * 4;
    when 'fives' then return c[5] * 5;
    when 'sixes' then return c[6] * 6;
    when 'onePair' then return coalesce(p[1], 0) * 2;
    when 'twoPairs' then return case when cardinality(p) >= 2 then (p[1] + p[2]) * 2 else 0 end;
    when 'threePairs' then return case when cardinality(p) = 3 then s else 0 end;
    when 'threeKind' then return coalesce(k3[1], 0) * 3;
    when 'fourKind' then return k4 * 4;
    when 'fiveKind' then return k5 * 5;
    when 'smallStraight' then return case when 0 < all(c[1:5]) then 15 else 0 end;
    when 'largeStraight' then return case when 0 < all(c[2:6]) then 20 else 0 end;
    when 'fullStraight' then return case when 0 < all(c) then 21 else 0 end;
    when 'fullHouse' then
      if cardinality(k3) = 0 or cardinality(p) < 2 then return 0; end if;
      o := case when p[1] = k3[1] then p[2] else p[1] end;
      return k3[1] * 3 + o * 2;
    when 'villa' then return case when cardinality(k3) = 2 then s else 0 end;
    when 'tower' then return case when k4 > 0 and cardinality(p) = 2 then s else 0 end;
    when 'chance' then return s;
    when 'kniffel' then return case when k6 > 0 then s + 100 else 0 end;
    when 'kniffel5' then return case when k5 > 0 then 50 else 0 end;
    when 'under10' then return case when s < 10 then 40 else 0 end;
    when 'over33' then return case when s > 33 then 40 else 0 end;
    else raise exception 'Unbekannte Kategorie: %', cat;
  end case;
end $$;

-- Mögliche Punktzahlen für den Zettel neu aufbauen (0 = gestrichen, geht überall)
delete from public.kniffel_values where variant = 'six';
insert into public.kniffel_values
  select distinct 'six', c, kniffel6_score(array[a,b,d,e,f,g], c)
    from generate_series(1,6) a, generate_series(a,6) b, generate_series(b,6) d, generate_series(d,6) e, generate_series(e,6) f, generate_series(f,6) g,
      unnest(kniffel_cats('{"variant":"six"}')) c
  union select 'six', c, 0 from unnest(kniffel_cats('{"variant":"six"}')) c;
