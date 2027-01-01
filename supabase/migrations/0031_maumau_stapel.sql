-- Mau-Mau: Dicke der beiden Stapel öffentlich machen (nur die Anzahl, nie die Karten).
-- state.pile = Ablage ohne die oberste Karte, state.stock = Nachziehstapel. Läuft bei jeder Änderung mit, ohne zusätzliches Update.
create or replace function public.mm_pile() returns trigger
language plpgsql security definer set search_path = public as $$
declare h jsonb;
begin
  select data into h from match_hidden where match_id = new.id;
  if h is not null then
    new.state := new.state || jsonb_build_object('pile', jsonb_array_length(coalesce(h->'discard', '[]')), 'stock', jsonb_array_length(coalesce(h->'deck', '[]')));
  end if;
  return new;
end $$;
revoke all on function public.mm_pile() from public, anon, authenticated;
drop trigger if exists mm_pile on public.matches;
create trigger mm_pile before update on public.matches for each row when (new.game = 'maumau' and new.status = 'playing') execute function public.mm_pile();
-- Laufende Partien einmal nachziehen
update public.matches set state = state where game = 'maumau' and status = 'playing' and not state ? 'pile';
