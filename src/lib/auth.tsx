import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { USER_DOMAIN } from '../config'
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
  updateProfile: (patch: Partial<Pick<Profile, 'cup' | 'dice'>>) => Promise<void>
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
  const signOut = async () => { await supabase.auth.signOut(); setProfile(null) }
  const updateProfile = async (patch: Partial<Pick<Profile, 'cup' | 'dice'>>) => {
    if (!profile) return
    setProfile({ ...profile, ...patch })
    const { error } = await supabase.from('profiles').update(patch).eq('id', profile.id)
    if (error) throw error
  }

  return (
    <Ctx.Provider value={{ session, profile, loading, signIn, signUp, signOut, updateProfile }}>{children}</Ctx.Provider>
  )
}
