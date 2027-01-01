// Profilbilder: kleine JPEGs aus der Tabelle avatars, auf dem Handy gemerkt. Neu geladen wird nur, was sich geändert hat (Spalte at)
import { useEffect, useSyncExternalStore } from 'react'
import { supabase } from './supabase'

interface Pic { at: string; img: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i
const AGAIN = 120_000
const key = (id: string) => `face:${id}`
const pics = new Map<string, Pic | null>()
const checked = new Map<string, number>()
const shown = new Map<string, number>() // wie oft gerade sichtbar
const subs = new Set<() => void>()
const queue = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined

const read = (id: string): Pic | null => {
  if (!pics.has(id)) {
    let p: Pic | null = null
    try { const x = JSON.parse(localStorage.getItem(key(id)) ?? 'null'); if (x?.at && String(x.img).startsWith('data:image/jpeg;base64,')) p = x } catch { /* egal */ }
    pics.set(id, p)
  }
  return pics.get(id)!
}
const put = (id: string, p: Pic | null) => {
  pics.set(id, p)
  try { if (p) localStorage.setItem(key(id), JSON.stringify(p)); else localStorage.removeItem(key(id)) } catch { /* Speicher voll: dann nur bis zum Neuladen */ }
}
const tell = () => subs.forEach((f) => f())

async function load() {
  timer = undefined
  const ids = [...queue].slice(0, 50)
  ids.forEach((id) => { queue.delete(id); checked.set(id, Date.now()) })
  if (queue.size) timer = setTimeout(load, 50)
  const fail = () => ids.forEach((id) => checked.delete(id)) // beim nächsten Mal nochmal
  const { data, error } = await supabase.from('avatars').select('user_id, at').in('user_id', ids)
  if (error || !data) return fail()
  const at = new Map((data as { user_id: string; at: string }[]).map((r) => [r.user_id, r.at]))
  for (const id of ids) if (!at.has(id) && read(id)) put(id, null)
  const fresh = ids.filter((id) => at.has(id) && read(id)?.at !== at.get(id))
  if (fresh.length) {
    const { data: rows, error: e2 } = await supabase.from('avatars').select('user_id, at, img').in('user_id', fresh)
    if (e2 || !rows) fail()
    else for (const r of rows as (Pic & { user_id: string })[]) put(r.user_id, { at: r.at, img: r.img })
  }
  tell()
}
const want = (id: string) => {
  if (Date.now() - (checked.get(id) ?? 0) < AGAIN) return
  queue.add(id)
  timer ??= setTimeout(load, 50)
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') shown.forEach((_, id) => want(id)) })

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
/** Bild eines Spielers als data-URL, null = keins. Gäste und lokale Spieler (keine Konto-ID) haben nie eins */
export function useAvatar(id?: string | null): string | null {
  const ok = !!id && UUID.test(id)
  const img = useSyncExternalStore(subscribe, () => (ok ? read(id)?.img ?? null : null))
  useEffect(() => {
    if (!ok) return
    shown.set(id, (shown.get(id) ?? 0) + 1); want(id)
    return () => { const n = shown.get(id)! - 1; if (n) shown.set(id, n); else shown.delete(id) }
  }, [ok, id])
  return img
}

/** Eigenes Bild speichern, null = entfernen */
export async function saveAvatar(me: string, img: string | null) {
  const { data, error } = await supabase.rpc('avatar_set', { p_img: img })
  if (error) throw error
  put(me, img ? { at: data as string, img } : null); checked.set(me, Date.now()); tell()
}
