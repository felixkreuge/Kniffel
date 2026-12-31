// Live-Updates: ein privater Kanal pro Person (Migration 0025). Die Datenbank schickt nur, was einen selbst betrifft.
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'

export interface LiveEvent { table: string; op: 'INSERT' | 'UPDATE' | 'DELETE'; row: Record<string, unknown> }
/** null = Verbindung war weg und ist wieder da: selbst frisch laden */
type Listener = (e: LiveEvent | null) => void
const subs = new Set<Listener>()
let ch: RealtimeChannel | null = null
let who: string | null = null
let ok = false
let was = false

/** Kommen Live-Updates gerade an? Wenn nicht, wird öfter selbst nachgefragt */
export const liveOk = () => ok
export function onLive(f: Listener) { subs.add(f); return () => { subs.delete(f) } }

async function open(uid: string) {
  await supabase.realtime.setAuth()
  if (who !== uid || ch) return
  const c = supabase.channel(`u-${uid}`, { config: { private: true } })
  ch = c
  c.on('broadcast', { event: 'db' }, ({ payload }) => subs.forEach((f) => f(payload as LiveEvent)))
    .subscribe((s) => {
      if (ch !== c) return
      ok = s === 'SUBSCRIBED'
      if (ok) { if (was) subs.forEach((f) => f(null)); was = true }
    })
}
function close() {
  const c = ch
  ch = null; ok = false
  if (c) supabase.removeChannel(c)
}
/** Nach dem Einloggen starten, liefert das Aufräumen */
export function startLive(uid: string) {
  who = uid; was = false
  open(uid)
  // Handy war weg: hängt der Kanal nach ein paar Sekunden noch, neu aufmachen
  const vis = () => { if (document.visibilityState === 'visible') setTimeout(() => { if (who === uid && !ok) { close(); open(uid) } }, 4000) }
  document.addEventListener('visibilitychange', vis)
  window.addEventListener('online', vis)
  return () => { who = null; close(); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', vis) }
}

/** Mehrere Meldungen kurz hintereinander = einmal laden */
export function soon(f: () => void, ms = 80) {
  let t: ReturnType<typeof setTimeout> | undefined
  return () => { clearTimeout(t); t = setTimeout(f, ms) }
}
