// Öffentliche Werte (Publishable/anon Key ist dafür gedacht, im Browser zu stehen –
// Sicherheit kommt über Row Level Security + Server-Funktionen).
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? 'https://YOUR-PROJECT.supabase.co'
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY ?? 'YOUR-PUBLISHABLE-KEY'
/** Interne Domain: aus Benutzername wird eine Platzhalter-Mail für Supabase Auth */
export const USER_DOMAIN = 'spieler.kniffel-berlin.de'
