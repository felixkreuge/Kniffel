// Öffentliche Werte (Publishable/anon Key ist dafür gedacht, im Browser zu stehen –
// Sicherheit kommt über Row Level Security + Server-Funktionen).
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? 'https://scbgffiancgsxusqvrok.supabase.co'
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_J9sm9k9_gZV7fh3Mcptpqw_vL0KCmOu'
/** Interne Domain: aus Benutzername wird eine Platzhalter-Mail für Supabase Auth */
export const USER_DOMAIN = 'spieler.kniffel-berlin.de'
/** Öffentlicher Schlüssel für Push-Nachrichten (der geheime Teil liegt nur bei Supabase) */
export const VAPID_PUBLIC = 'BM1datF9Po9QqcY_c8gauKf83bVAMwROnYvEk3Q-N9cH1Iv0TTbWXCfji21q-VDlM4CMQuYmyt_lRrvY3Dl2aDE'
