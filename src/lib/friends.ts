import { useCallback, useEffect, useState } from 'react'
import { onLive } from './live'
import { supabase } from './supabase'

export interface Friend { id: string; name: string; status: 'friend' | 'in' | 'out'; online: boolean; seen: string | null }
export interface Mate { id: string; name: string; online?: boolean }

/** Freunde + Anfragen, live */
export function useFriends(me: string) {
  const [rows, setRows] = useState<Friend[] | null>(null)
  const reload = useCallback(async () => {
    const { data } = await supabase.rpc('friends_list')
    if (data) setRows(data as Friend[])
  }, [])
  useEffect(() => {
    reload()
    const tick = () => { if (document.visibilityState === 'visible') reload() }
    const t = setInterval(tick, 30_000)
    document.addEventListener('visibilitychange', tick)
    const off = onLive((e) => { if (!e || e.table === 'friendships') reload() })
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); off() }
  }, [me, reload])
  return { rows, reload }
}

export async function lastOpponents(): Promise<Mate[]> {
  const { data } = await supabase.rpc('player_stats')
  return ((data?.opponents ?? []) as Mate[]).map(({ id, name }) => ({ id, name }))
}

/** Vorschläge beim Einladen: erst Freunde (online zuerst), dann letzte Gegner */
export async function loadMates(max = 8): Promise<Mate[]> {
  const [{ data }, opp] = await Promise.all([supabase.rpc('friends_list'), lastOpponents()])
  const fr = ((data ?? []) as Friend[]).filter((f) => f.status === 'friend')
  return [...fr, ...opp.filter((o) => !fr.some((f) => f.id === o.id))].slice(0, Math.max(max, fr.length)).map(({ id, name, ...r }) => ({ id, name, online: 'online' in r ? !!r.online : undefined }))
}

export function seenText(f: Friend): string {
  if (f.online) return 'online'
  if (!f.seen) return 'noch nicht gesehen'
  const min = Math.max(1, Math.round((Date.now() - new Date(f.seen).getTime()) / 60_000))
  if (min < 60) return `vor ${min} Min.`
  if (min < 24 * 60) return `vor ${Math.round(min / 60)} Std.`
  const d = Math.round(min / 1440)
  return d === 1 ? 'gestern' : `vor ${d} Tagen`
}

/** Spieler suchen: nach Anzeigename oder Login-Name */
export async function findPlayers(q: string, me: string, max = 8): Promise<Mate[]> {
  const t = q.replace(/["\\%*]/g, '').trim()
  if (t.length < 2) return []
  const { data } = await supabase.from('profiles').select('id, display_name').or(`display_name.ilike."%${t}%",username.ilike."%${t}%"`).eq('is_bot', false).neq('id', me).limit(max)
  return ((data ?? []) as { id: string; display_name: string }[]).map((p) => ({ id: p.id, name: p.display_name }))
}
