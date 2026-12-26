// Push-Nachrichten auf diesem Gerät an-/abmelden. Wann etwas verschickt wird, entscheidet der Server (Migration 0019).
import { VAPID_PUBLIC } from '../config'
import { supabase } from './supabase'

export type PushState = 'on' | 'off' | 'denied' | 'install' | 'unsupported'
const key = (uid: string) => `kniffel-push-${uid}`
const wants = (uid: string) => { try { return localStorage.getItem(key(uid)) === '1' } catch { return false } }
const setWants = (uid: string, on: boolean) => { try { if (on) localStorage.setItem(key(uid), '1'); else localStorage.removeItem(key(uid)) } catch { /* egal */ } }

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export function pushState(uid: string): PushState {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return isIos() && !installed() ? 'install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  return Notification.permission === 'granted' && wants(uid) ? 'on' : 'off'
}

const appKey = () => {
  const s = atob(VAPID_PUBLIC.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}
const ready = () => Promise.race([
  navigator.serviceWorker.ready,
  new Promise<never>((_, no) => setTimeout(() => no(new Error('App einmal neu laden und nochmal versuchen')), 8000)),
])

async function register() {
  const reg = await ready()
  const opts = { userVisibleOnly: true, applicationServerKey: appKey() }
  let sub: PushSubscription
  try { sub = await reg.pushManager.subscribe(opts) } catch (e) {
    // alte Anmeldung mit anderem Schlüssel
    const old = await reg.pushManager.getSubscription()
    if (!old) throw e
    await old.unsubscribe()
    sub = await reg.pushManager.subscribe(opts)
  }
  const j = sub.toJSON()
  const { error } = await supabase.rpc('push_subscribe', { p_endpoint: sub.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth })
  if (error) throw error
}

/** Nach Tipp auf „An“ (iPhone verlangt dafür einen echten Tipp) */
export async function enablePush(uid: string): Promise<PushState> {
  const p = await Notification.requestPermission()
  if (p !== 'granted') return pushState(uid)
  await register()
  setWants(uid, true)
  return 'on'
}
async function unregister() {
  const reg = await navigator.serviceWorker?.getRegistration()
  const sub = await reg?.pushManager?.getSubscription()
  if (!sub) return
  await supabase.rpc('push_unsubscribe', { p_endpoint: sub.endpoint })
  await sub.unsubscribe()
}
export async function disablePush(uid: string) {
  setWants(uid, false)
  await unregister()
}
/** Beim App-Start: Adresse auffrischen (Browser tauschen sie ab und zu) */
export const syncPush = (uid: string) => { if (pushState(uid) === 'on') register().catch(() => {}) }
/** Beim Ausloggen: Gerät abmelden, Wunsch merken */
export const logoutPush = () => Promise.race([unregister().catch(() => {}), new Promise((r) => setTimeout(r, 3000))])
