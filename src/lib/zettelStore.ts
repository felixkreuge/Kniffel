// Alle offenen Zettel auf diesem Handy (auch ohne Netz) + Abgleich der geteilten mit dem Server.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { liveOk, onLive } from './live'
import { withSecret } from './secret'
import { errText, rpcT, supabase } from './supabase'
import { ZRow, Zettel, mergeRow, payload, upgrade } from './zettel'

const KEY = 'kniffel-zettel-liste'
const OLD_KEY = 'kniffel-zettel' // bis 30.12.2026: genau ein Zettel

export function readStore(s: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): Zettel[] {
  let all: Zettel[] = []
  try { all = (JSON.parse(s.getItem(KEY) ?? '[]') as Zettel[]).filter((z) => z?.id && z.players?.length) } catch { /* kaputt */ }
  try {
    const old = JSON.parse(s.getItem(OLD_KEY) ?? 'null') as Zettel | null
    if (old?.id && old.players?.length) {
      if (!all.some((z) => z.id === old.id)) all = [old, ...all]
      s.setItem(KEY, JSON.stringify(all)) // erst sicher übernehmen, dann den alten Eintrag löschen
      s.removeItem(OLD_KEY)
    }
  } catch { /* egal */ }
  return all
}

let zettel: Zettel[] | null = null
const subs = new Set<() => void>()
const all = () => (zettel ??= readStore(localStorage))
const write = (next: Zettel[]) => {
  zettel = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* egal */ }
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) { zettel = null; subs.forEach((f) => f()) } })

const get = (id: string) => all().find((z) => z.id === id)
const set = (z: Zettel) => write(get(z.id) ? all().map((x) => (x.id === z.id ? z : x)) : [z, ...all()])
/** In dieser Sitzung geschlossen: eine verspätete Server-Antwort holt ihn nicht zurück */
const closed = new Set<string>()
const remove = (id: string) => { closed.add(id); write(all().filter((z) => z.id !== id)) }
const take = (r: ZRow) => {
  if (r.status !== 'open') { if (get(r.id)) remove(r.id) } else if (!closed.has(r.id)) set(mergeRow(get(r.id), r))
}

type Err = string | null
type Note = (msg: string) => void
const flying = new Map<string, Promise<Err>>()
/** Wartende Einträge zum Server bringen. Ergebnis: null = alles angekommen */
function flush(id: string, note?: Note): Promise<Err> {
  const running = flying.get(id)
  if (running) return running.then(() => (needs(id) ? flush(id, note) : null))
  const p = send(id, note).finally(() => flying.delete(id))
  flying.set(id, p)
  return p
}
const needs = (id: string) => { const z = get(id); return !!z?.shared && (!!z.fresh || !!z.pending?.length) }
async function send(id: string, note?: Note): Promise<Err> {
  while (needs(id)) {
    const z = get(id)!
    if (z.fresh) {
      const { data, error } = await rpcT<ZRow>('zettel_create', { p_id: id, p_name: z.name ?? '', p_rules: z.rules, p_players: z.players, p_cur: z.cur })
      if (error?.network) return error.message
      const now = get(id)
      if (!now) return null
      if (error) { // bleibt als normaler Zettel auf diesem Handy, es geht nichts verloren
        set({ ...now, shared: false, fresh: false, pending: [] })
        note?.(`Teilen ging nicht: ${errText(error)}`)
        return error.message
      }
      take({ ...data! })
    } else {
      const ops = z.pending!.slice(0, 200)
      const { data, error } = await rpcT<ZRow>('zettel_ops', { p_id: id, p_ops: ops })
      if (error?.network) return error.message
      const now = get(id)
      if (!now) return null
      if (error) {
        if (/abgeschlossen|nicht gefunden/.test(error.message) && !/Spieler/.test(error.message)) { remove(id); note?.('Der Zettel wurde schon abgeschlossen') }
        else { set({ ...now, pending: now.pending!.slice(ops.length), rev: 0 }); note?.(errText(error)); await pull() }
        return error.message
      }
      set({ ...now, pending: now.pending!.slice(ops.length) })
      take(data!)
    }
  }
  return null
}

/** Stand aller geteilten Zettel holen */
async function pull(): Promise<boolean> {
  const known = all().filter((z) => z.shared && !z.fresh).map((z) => z.id)
  const { data, error } = await supabase.from('zettel').select('*').eq('status', 'open')
  if (error || !data) return false
  const rows = data as ZRow[]
  known.filter((id) => !rows.some((r) => r.id === id) && get(id)).forEach(remove)
  rows.forEach(take)
  return true
}

export function useZettel(me: string, note?: Note) {
  const list = useSyncExternalStore(subscribe, all)
  const [synced, setSynced] = useState(false)
  const mine = useMemo(() => list.filter((z) => z.players.some((p) => p.id === me)), [list, me])

  const sync = useCallback(async () => {
    await Promise.all(all().filter((z) => needs(z.id) && z.players.some((p) => p.id === me)).map((z) => flush(z.id, note)))
    await pull()
    setSynced(true)
  }, [me, note])

  useEffect(() => {
    sync()
    const tick = () => { if (document.visibilityState === 'visible') sync() }
    // Kommen Live-Updates an, reicht einmal pro Minute zur Sicherheit
    let n = 0
    const t = setInterval(() => { if (!liveOk() || ++n % 3 === 0) tick() }, 20_000)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('online', tick)
    const off = onLive((e) => { if (!e) sync(); else if (e.table === 'zettel') take(e.row as unknown as ZRow) })
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); window.removeEventListener('online', tick); off() }
  }, [me, sync])

  const change = useCallback((id: string, f: (z: Zettel) => Zettel) => {
    const z = get(id)
    if (!z) return
    set(f(z))
    if (needs(id)) flush(id, note)
  }, [note])
  const add = useCallback((z: Zettel) => { set(z); if (z.shared) flush(z.id, note) }, [note])

  /** Wegwerfen. Geteilt: Ersteller für alle, sonst nur bei mir ausblenden */
  const drop = useCallback(async (z: Zettel): Promise<Err> => {
    if (z.shared && !z.fresh) {
      const { error } = await rpcT('zettel_drop', { p_id: z.id })
      if (error) return error.network ? 'Kein Netz – ein geteilter Zettel lässt sich nur online wegwerfen' : errText(error)
    }
    remove(z.id)
    return null
  }, [])

  /** Speichern & werten */
  const finish = useCallback(async (z: Zettel): Promise<Err> => {
    const offline = 'Kein Netz – Zettel bleibt hier gespeichert, versuch’s gleich nochmal'
    if (z.shared) {
      const e = await flush(z.id)
      if (e || !get(z.id)) return e ? offline : 'Der Zettel wurde schon abgeschlossen'
    }
    const { error } = z.shared ? await rpcT('zettel_finish', { p_id: z.id }, 15000) : await rpcT('paper_submit', payload(z), 15000)
    if (error) return error.network ? offline : errText(error)
    remove(z.id)
    return null
  }, [])

  /** Kumpel dazuholen (guest = übernimmt den Platz eines Gastes). Aus einem lokalen Zettel wird dabei ein geteilter. */
  const invite = useCallback(async (z: Zettel, user: string, guest?: string): Promise<Err> => {
    if (!z.shared) {
      const { data, error } = await rpcT<ZRow>('zettel_create', { p_id: z.id, p_name: z.name ?? '', p_rules: z.rules, p_players: z.players, p_cur: z.cur })
      if (error) return error.network ? 'Kein Netz – gleich nochmal versuchen' : errText(error)
      take(data!)
    }
    const e = await flush(z.id)
    if (e) return e
    const { data, error } = await rpcT<ZRow>('zettel_add', { p_id: z.id, p_user: user, p_guest: guest ?? null })
    if (error) return error.network ? 'Kein Netz – gleich nochmal versuchen' : errText(error)
    take(data!)
    return null
  }, [])

  /** Auf die aktuellen Punkte umrechnen */
  const modernize = useCallback(async (z: Zettel): Promise<Err> => {
    if (!z.shared) { set(upgrade(z)); return null }
    const e = await flush(z.id)
    if (e) return 'Kein Netz – gleich nochmal versuchen'
    const { data, error } = await rpcT<ZRow>('zettel_upgrade', { p_id: z.id })
    if (error) return error.network ? 'Kein Netz – gleich nochmal versuchen' : errText(error)
    take(data!)
    return null
  }, [])

  /** Punktestand für alle auf dem Zettel verstecken (nur der Ersteller) */
  const secret = useCallback(async (z: Zettel, on: boolean): Promise<Err> => {
    if (!z.shared) { set({ ...z, rules: withSecret(z.rules, on) }); return null }
    if (await flush(z.id)) return 'Kein Netz – gleich nochmal versuchen'
    const { data, error } = await rpcT<ZRow>('zettel_secret', { p_id: z.id, p_on: on })
    if (error) return error.network ? 'Kein Netz – gleich nochmal versuchen' : errText(error)
    take(data!)
    return null
  }, [])

  return { list: mine, synced, change, add, drop, finish, invite, modernize, secret }
}
export type ZettelStore = ReturnType<typeof useZettel>
