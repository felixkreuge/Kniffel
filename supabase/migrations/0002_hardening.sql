-- Härtung nach Supabase-Advisor: feste search_path, Indizes für Fremdschlüssel
alter function public.kniffel_score(int[], text, boolean) set search_path = public;
alter function public.kniffel_total(jsonb, int) set search_path = public;
alter function public.kniffel_categories() set search_path = public;
alter function public.kniffel_rules(jsonb) set search_path = public;
create index if not exists games_created_by on public.games(created_by);
create index if not exists games_current_player on public.games(current_player);
create index if not exists games_winner on public.games(winner);
create index if not exists games_rematch on public.games(rematch_id);
