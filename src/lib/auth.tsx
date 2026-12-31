import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { USER_DOMAIN } from '../config'
import { onLive, startLive } from './live'
import { logoutPush } from './push'
import type { Profile } from './types'

export const USERNAME_RE = /^[A-Za-z0-9_.-]{3,20}$/
export const toEmail = (username: string) => `${username.trim().toLowerCase()}@${USER_DOMAIN}`

interface AuthCtx {
  session: Session | null
  profile: Profile | null
  loading: boolean
  signIn: (u: string, p: string) => Promise<void>
  signUp: (u: string, p: string) => Promise<void>
  signOut: () => Promise<void>
  updateProfile: (patch: Partial<Pick<Profile, 'cup' | 'dice' | 'background' | 'gear'>>) => Promise<void>
  /** Anzeigename ändern, der Login-Name bleibt */
  rename: (name: string) => Promise<void>
  /** Lokal ändern (z. B. Coins nach Casino-Spiel) */
  patchLocal: (patch: Partial<Profile>) => void
  refreshProfile: () => Promise<void>
  /** Coins-Updates vom Server zurückhalten (z. B. während Casino-Animation) */
  holdCoins: (on: boolean) => void
}
const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(async (uid: string) => {
    for (let i = 0; i < 5; i++) {
      const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle()
      if (data) { setProfile(data as Profile); return }
      await new Promise((r) => setTimeout(r, 400))
    }
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      if (data.session) await loadProfile(data.session.user.id)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s)
      if (!s) setProfile(null)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadProfile])

  const signIn = async (u: string, p: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: toEmail(u), password: p })
    if (error) throw error
    await loadProfile(data.user.id)
  }
  const signUp = async (u: string, p: string) => {
    if (!USERNAME_RE.test(u.trim())) throw new Error('Name: 3–20 Zeichen, nur Buchstaben, Zahlen, _ . -')
    if (p.length < 6) throw new Error('Passwort braucht mindestens 6 Zeichen')
    const { data: taken } = await supabase.rpc('username_taken', { p_username: u.trim() })
    if (taken) throw new Error('Der Name ist schon vergeben')
    const { data, error } = await supabase.auth.signUp({
      email: toEmail(u), password: p, options: { data: { username: u.trim() } },
    })
    if (error) throw error
    if (!data.session) {
      // Falls E-Mail-Bestätigung doch aktiv ist: direkt einloggen versuchen
      await signIn(u, p)
      return
    }
    await loadProfile(data.user!.id)
  }
  const signOut = async () => { await logoutPush(); await supabase.rpc('seen_ping', { p_on: false }); await supabase.auth.signOut(); setProfile(null) }
  const updateProfile = async (patch: Partial<Pick<Profile, 'cup' | 'dice' | 'background' | 'gear'>>) => {
    if (!profile) return
    const before = profile
    setProfile({ ...profile, ...patch })
    const { data, error } = await supabase.from('profiles').update(patch).eq('id', profile.id).select().single()
    if (error) { setProfile(before); throw error }
    setProfile(data as Profile)
  }
  const rename = async (name: string) => {
    const { data, error } = await supabase.rpc('set_display_name', { p_name: name })
    if (error) throw error
    setProfile((p) => (p ? { ...p, display_name: data as string } : p))
  }
  const coinHold = useRef(false)
  const holdCoins = useCallback((on: boolean) => { coinHold.current = on }, [])
  const patchLocal = useCallback((patch: Partial<Profile>) => setProfile((p) => (p ? { ...p, ...patch } : p)), [])
  const refreshProfile = useCallback(async () => {
    const uid = session?.user.id
    if (uid) await loadProfile(uid)
  }, [session, loadProfile])

  // Coins/XP live halten (Belohnungen kommen vom Server)
  const uid = session?.user.id
  useEffect(() => {
    if (!uid) return
    const stop = startLive(uid)
    const off = onLive((e) => {
      if (e && e.table !== 'profiles') return
      if (!e) { if (!coinHold.current) loadProfile(uid); return }
      const n = e.row as unknown as Profile
      setProfile((old) => (old ? { ...old, ...n, coins: coinHold.current ? old.coins : n.coins } : old))
    })
    return () => { off(); stop() }
  }, [uid, loadProfile])

  return (
    <Ctx.Provider value={{ session, profile, loading, signIn, signUp, signOut, updateProfile, rename, patchLocal, refreshProfile, holdCoins }}>{children}</Ctx.Provider>
  )
}
