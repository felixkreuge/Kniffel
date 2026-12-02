import { createClient } from '@supabase/supabase-js'
import { SUPABASE_KEY, SUPABASE_URL } from '../config'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'kniffel-auth' },
  realtime: { params: { eventsPerSecond: 20 } },
})

export function errText(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e)
  if (/Invalid login credentials/i.test(m)) return 'Benutzername oder Passwort falsch'
  if (/already registered|already exists/i.test(m)) return 'Der Name ist schon vergeben'
  if (/Password should be at least/i.test(m)) return 'Passwort braucht mindestens 6 Zeichen'
  if (/rate limit/i.test(m)) return 'Zu viele Versuche – kurz warten'
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Keine Verbindung – Internet checken'
  return m
}
