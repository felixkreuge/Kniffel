-- Partie selbst abbrechen. Allein gegen Bots und ohne Einsatz: spurlos löschen, zählt nirgends.
-- Sonst wie Verlassen (match_leave): gegen Leute ist es Aufgeben, Einsätze regelt das Spiel. Sonst könnte man Niederlagen wegklicken.
-- Liefert true, wenn die Partie gelöscht wurde.
create or replace function public.match_cancel(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m matches;
begin
  select * into m from matches where id = p_id for update;
  if not found or me is null or not exists (select 1 from match_players where match_id = p_id and user_id = me) then raise exception 'Spiel nicht gefunden'; end if;
  if m.status = 'playing' and m.stake = 0 and m.pot = 0
    and not exists (select 1 from match_players where match_id = p_id and user_id <> me and not is_bot) then
    delete from matches where id = p_id;
    return true;
  end if;
  perform match_leave(p_id);
  return false;
end $$;
revoke all on function public.match_cancel(uuid) from public, anon;
grant execute on function public.match_cancel(uuid) to authenticated;
