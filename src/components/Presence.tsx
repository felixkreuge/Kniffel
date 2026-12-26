import { useEffect, useRef } from 'react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { SUPABASE_KEY, SUPABASE_URL } from '../config'
import { syncPush } from '../lib/push'

/** Meldet „App offen“ (Online-Punkt, keine Push-Nachricht nötig) und öffnet angetippte Nachrichten */
export function Presence() {
  const { session } = useAuth()
  const uid = session?.user.id
  const token = useRef<string>()
  token.current = session?.access_token

  useEffect(() => {
    if (!uid) return
    syncPush(uid)
    const on = () => { if (document.visibilityState === 'visible') supabase.rpc('seen_ping', { p_on: true }).then(() => {}) }
    // keepalive: kommt auch an, wenn die App im selben Moment weggewischt wird
    const off = () => {
      if (!token.current) return
      fetch(`${SUPABASE_URL}/rest/v1/rpc/seen_ping`, {
        method: 'POST', keepalive: true, body: '{"p_on":false}',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${token.current}` },
      }).catch(() => {})
    }
    const vis = () => (document.visibilityState === 'visible' ? on() : off())
    on()
    const t = setInterval(on, 20_000)
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('pagehide', off)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('pagehide', off) }
  }, [uid])

  useEffect(() => {
    const go = (e: MessageEvent) => { if (typeof e.data?.go === 'string' && e.data.go.startsWith('/')) window.location.hash = e.data.go }
    navigator.serviceWorker?.addEventListener('message', go)
    return () => navigator.serviceWorker?.removeEventListener('message', go)
  }, [])
  return null
}
