-- Geteilte Zettel: alle Mitspieler mit Account sehen denselben Zettel live und dürfen eintragen.
-- Gespeichert wird Feld für Feld (zettel_ops), damit sich zwei Handys nicht gegenseitig überschreiben.
-- Reine Gäste-Zettel bleiben nur auf dem Handy.
create table if not exists public.zettel (
  id uuid primary key,
  owner uuid not null references public.profiles(id) on delete cascade,
  name text not null default '',
  rules jsonb not null,
  players jsonb not null,          -- [{ id, name, guest, scores, bonus }], id = Account oder frei gewählt bei Gästen
  cur int not null default 0,      -- wer ist dran
  members uuid[] not null,         -- wer sieht den Zettel
  status text not null default 'open' check (status in ('open', 'done', 'aborted')),
  rev int not null default 1,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists zettel_members on public.zettel using gin (members);
create index if not exists zettel_owner on public.zettel(owner);
alter table public.zettel enable row level security;
drop policy if exists zettel_read on public.zettel;
create policy zettel_read on public.zettel for select to authenticated using ((select auth.uid()) = any(members));
revoke all on public.zettel from anon, authenticated;
grant select on public.zettel to authenticated;

create or replace function public.zettel_full(r jsonb, s jsonb) returns boolean
language sql immutable set search_path = public as $$
  select (select count(*) from jsonb_object_keys(s)) >= cardinality(kniffel_cats(r)) $$;

-- Nächster mit offenen Feldern nach Platz i (Spiegel von nextOpen in src/lib/zettel.ts)
create or replace function public.zettel_next(r jsonb, ps jsonb, i int) returns int
language sql immutable set search_path = public as $$
  select coalesce((select (i + k) % jsonb_array_length(ps) from generate_series(1, jsonb_array_length(ps)) k
    where not zettel_full(r, ps->((i + k) % jsonb_array_length(ps))->'scores') order by k limit 1), i) $$;

create or replace function public.zettel_bonus_ok(r jsonb, s jsonb, b int) returns boolean
language sql immutable set search_path = public as $$
  select b = 0 or (b between 100 and 1200 and b % 100 = 0 and coalesce((r->>'extraBonus')::boolean, false) and coalesce(s->>'kniffel', '') = '50') $$;

create or replace function public.zettel_value_ok(r jsonb, c text, v jsonb) returns boolean
language sql stable set search_path = public as $$
  select coalesce(c = any(kniffel_cats(r)) and case when jsonb_typeof(v) = 'number' then
    exists (select 1 from kniffel_values where variant = kniffel_variant(r) and cat = c and pts::numeric = (v #>> '{}')::numeric) else false end, false) $$;

-- Anlegen (auch mit schon eingetragenen Punkten, wenn ein Kumpel später dazukommt). Doppelt senden ist harmlos.
create or replace function public.zettel_create(p_id uuid, p_name text, p_rules jsonb, p_players jsonb, p_cur int) returns zettel
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r jsonb := kniffel_rules(p_rules); z zettel; p jsonb; ps jsonb := '[]'; mem uuid[] := '{}'; u uuid; nm text; f record;
begin
  if me is null then raise exception 'Nicht eingeloggt'; end if;
  select * into z from zettel where id = p_id;
  if found then
    if me = any(z.members) then return z; end if;
    raise exception 'Ungültig';
  end if;
  if p_id is null or jsonb_typeof(p_players) is distinct from 'array' or length(p_players::text) > 20000 then raise exception 'Ungültig'; end if;
  if jsonb_array_length(p_players) not between 1 and 8 then raise exception '1 bis 8 Spieler'; end if;
  if (select count(*) from zettel where owner = me and status = 'open') >= 20 then raise exception 'Zu viele offene Zettel – erst einen abschließen'; end if;
  if (select count(distinct x->>'id') from jsonb_array_elements(p_players) x) <> jsonb_array_length(p_players) then raise exception 'Spieler doppelt'; end if;
  for p in select * from jsonb_array_elements(p_players) loop
    if jsonb_typeof(p->'scores') is distinct from 'object' then raise exception 'Ungültig'; end if;
    for f in select * from jsonb_each(p->'scores') loop
      if not zettel_value_ok(r, f.key, f.value) then raise exception 'Unmögliche Punktzahl im Feld %', f.key; end if;
    end loop;
    if not zettel_bonus_ok(r, p->'scores', coalesce((p->>'bonus')::int, 0)) then raise exception 'Extra-Bonus passt nicht'; end if;
    if coalesce((p->>'guest')::boolean, false) then
      if coalesce(p->>'id', '') !~ '^g[A-Za-z0-9-]{1,40}$' then raise exception 'Ungültig'; end if;
      nm := left(coalesce(nullif(trim(p->>'name'), ''), 'Gast'), 14);
    else
      u := (p->>'id')::uuid;
      select display_name into nm from profiles where id = u and not is_bot;
      if not found then raise exception 'Spieler nicht gefunden'; end if;
      mem := mem || u;
    end if;
    ps := ps || jsonb_build_object('id', p->>'id', 'name', nm, 'guest', coalesce((p->>'guest')::boolean, false), 'scores', p->'scores', 'bonus', coalesce((p->>'bonus')::int, 0));
  end loop;
  if not coalesce(me = any(mem), false) then raise exception 'Du musst selbst mitspielen'; end if;
  if cardinality(mem) > 6 then raise exception 'Höchstens 6 Accounts'; end if;
  insert into zettel(id, owner, name, rules, players, cur, members)
    values (p_id, me, left(trim(coalesce(p_name, '')), 24), r, ps, least(greatest(coalesce(p_cur, 0), 0), jsonb_array_length(ps) - 1), mem) returning * into z;
  select display_name into nm from profiles where id = me;
  foreach u in array mem loop
    perform push_notify(u, 'zettel-' || z.id, '📝 ' || nm || ' hat einen Zettel für euch', 'Ihr könnt beide eintragen', '/zettel/' || z.id);
  end loop;
  return z;
end $$;

-- p_ops: [{ p: Spieler, c: Feld|null, v: Punkte|null (leeren), b: Extra-Bonus|null, cur: Platz|null }, …] (Spiegel von applyOp)
create or replace function public.zettel_ops(p_id uuid, p_ops jsonb) returns zettel
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); z zettel; o jsonb; i int; s jsonb; b int; ps jsonb; cu int; c text; neu boolean;
begin
  select * into z from zettel where id = p_id for update;
  if not found or me is null or not (me = any(z.members)) then raise exception 'Zettel nicht gefunden'; end if;
  if z.status <> 'open' then raise exception 'Zettel ist schon abgeschlossen'; end if;
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) > 300 then raise exception 'Ungültig'; end if;
  if jsonb_array_length(p_ops) = 0 then return z; end if;
  ps := z.players; cu := z.cur;
  for o in select * from jsonb_array_elements(p_ops) loop
    i := (select (n - 1)::int from jsonb_array_elements(ps) with ordinality t(x, n) where x->>'id' = o->>'p');
    if i is null then raise exception 'Spieler nicht gefunden'; end if;
    s := ps->i->'scores'; b := (ps->i->>'bonus')::int; c := o->>'c'; neu := false;
    if c is not null then
      if not (c = any(kniffel_cats(z.rules))) then raise exception 'Unbekannte Kategorie'; end if;
      if o->>'v' is null then s := s - c;
      else
        if not zettel_value_ok(z.rules, c, o->'v') then raise exception 'Unmögliche Punktzahl im Feld %', c; end if;
        neu := not (s ? c);
        s := s || jsonb_build_object(c, (o->>'v')::int);
      end if;
    end if;
    if o->>'b' is not null then b := (o->>'b')::int; end if;
    if coalesce(s->>'kniffel', '') <> '50' then b := 0; end if;
    if not zettel_bonus_ok(z.rules, s, b) then raise exception 'Extra-Bonus passt nicht'; end if;
    ps := jsonb_set(ps, array[i::text], (ps->i) || jsonb_build_object('scores', s, 'bonus', b));
    if o->>'cur' is not null then cu := least(greatest((o->>'cur')::int, 0), jsonb_array_length(ps) - 1);
    elsif neu then cu := zettel_next(z.rules, ps, i); end if;
  end loop;
  update zettel set players = ps, cur = cu, rev = rev + 1, updated_at = now() where id = p_id returning * into z;
  return z;
end $$;

-- Kumpel dazuholen: als neuer Spieler oder auf dem Platz eines Gastes (übernimmt dessen Punkte)
create or replace function public.zettel_add(p_id uuid, p_user uuid, p_guest text default null) returns zettel
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); z zettel; nm text; mine text; i int; ps jsonb;
begin
  select * into z from zettel where id = p_id for update;
  if not found or me is null or not (me = any(z.members)) then raise exception 'Zettel nicht gefunden'; end if;
  if z.status <> 'open' then raise exception 'Zettel ist schon abgeschlossen'; end if;
  select display_name into nm from profiles where id = p_user and not is_bot;
  if not found then raise exception 'Spieler nicht gefunden'; end if;
  if p_user = any(z.members) then return z; end if;
  ps := z.players;
  i := (select (n - 1)::int from jsonb_array_elements(ps) with ordinality t(x, n) where x->>'id' = p_user::text);
  if i is null then -- sonst: war schon Mitspieler und hatte den Zettel nur ausgeblendet
    if (select count(*) from jsonb_array_elements(ps) x where not (x->>'guest')::boolean) >= 6 then raise exception 'Höchstens 6 Accounts'; end if;
    if p_guest is not null then
      i := (select (n - 1)::int from jsonb_array_elements(ps) with ordinality t(x, n) where x->>'id' = p_guest and (x->>'guest')::boolean);
      if i is null then raise exception 'Gast nicht gefunden'; end if;
      ps := jsonb_set(ps, array[i::text], (ps->i) || jsonb_build_object('id', p_user, 'name', nm, 'guest', false));
    else
      if jsonb_array_length(ps) >= 8 then raise exception 'Der Zettel ist voll (8 Spieler)'; end if;
      ps := ps || jsonb_build_object('id', p_user, 'name', nm, 'guest', false, 'scores', '{}'::jsonb, 'bonus', 0);
    end if;
  end if;
  update zettel set players = ps, members = members || p_user, rev = rev + 1, updated_at = now(),
    cur = case when zettel_full(rules, ps->cur->'scores') then zettel_next(rules, ps, cur) else cur end
    where id = p_id returning * into z;
  select display_name into mine from profiles where id = me;
  perform push_notify(p_user, 'zettel-' || z.id, '📝 ' || mine || ' hat dich auf den Zettel geholt', 'Ihr könnt beide eintragen', '/zettel/' || z.id);
  return z;
end $$;

-- Wegwerfen: der Ersteller für alle, Mitspieler blenden ihn nur bei sich aus
create or replace function public.zettel_drop(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  update zettel set status = 'aborted', rev = rev + 1, updated_at = now() where id = p_id and owner = me and status = 'open';
  if found then return; end if;
  update zettel set members = array_remove(members, me), rev = rev + 1, updated_at = now() where id = p_id and owner <> me and me = any(members) and status = 'open';
end $$;

-- Abschließen: wertet genau das, was auf dem Server steht (danach bestätigt wie bisher ein Mitspieler)
create or replace function public.zettel_finish(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); z zettel;
begin
  select * into z from zettel where id = p_id for update;
  if not found or me is null or not (me = any(z.members)) then raise exception 'Zettel nicht gefunden'; end if;
  if z.status = 'done' then return z.id; end if;
  if z.status <> 'open' then raise exception 'Zettel ist schon abgeschlossen'; end if;
  perform paper_submit(z.id, z.rules, (select jsonb_agg(jsonb_build_object('user', case when not (x->>'guest')::boolean then x->>'id' end,
    'name', x->>'name', 'scores', x->'scores', 'bonus', (x->>'bonus')::int) order by n) from jsonb_array_elements(z.players) with ordinality t(x, n)));
  update zettel set status = 'done', rev = rev + 1, updated_at = now() where id = p_id;
  return z.id;
end $$;

do $$ declare f text; begin
  foreach f in array array['zettel_full(jsonb,jsonb)', 'zettel_next(jsonb,jsonb,int)', 'zettel_bonus_ok(jsonb,jsonb,int)', 'zettel_value_ok(jsonb,text,jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['zettel_create(uuid,text,jsonb,jsonb,int)', 'zettel_ops(uuid,jsonb)', 'zettel_add(uuid,uuid,text)', 'zettel_drop(uuid)', 'zettel_finish(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'zettel') then
    alter publication supabase_realtime add table public.zettel;
  end if;
end $$;
