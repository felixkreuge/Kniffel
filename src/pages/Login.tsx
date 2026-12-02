import { FormEvent, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../lib/auth'
import { errText } from '../lib/supabase'
import { Logo } from '../components/ui'
import { Die } from '../components/Die'
import { DEFAULT_DICE } from '../lib/cosmetics'

export function Login() {
  const { session, profile, signIn, signUp } = useAuth()
  const nav = useNavigate()
  const loc = useLocation() as { state?: { from?: string } }
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [u, setU] = useState('')
  const [p, setP] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [spin, setSpin] = useState(0)

  // Nach Login nur zu Spiel-/Einladungslinks zurück, sonst Startseite
  const target = /^\/(game|join)\//.test(loc.state?.from ?? '') ? loc.state!.from! : '/'
  if (session && profile) return <Navigate to={target} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(''); setBusy(true); setSpin((s) => s + 1)
    try {
      if (mode === 'login') await signIn(u, p)
      else await signUp(u, p)
      nav(target, { replace: true })
    } catch (e) {
      setErr(errText(e))
    } finally { setBusy(false) }
  }

  return (
    <div className="min-h-dvh max-w-md mx-auto px-6 pt-safe flex flex-col">
      <div className="flex-1 flex flex-col justify-center gap-8 py-8">
        <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center gap-6">
          <div className="flex gap-2" onClick={() => setSpin((s) => s + 1)}>
            {[6, 6, 6, 6, 6].map((v, i) => <Die key={i} value={v} style={DEFAULT_DICE} size={46} rollKey={spin} />)}
          </div>
          <Logo />
          <p className="text-muted text-center text-sm">Live-Kniffel gegen deine Kumpels.<br />Ehrlich gewürfelt, auf dem Server.</p>
        </motion.div>

        <div className="glass rounded-3xl p-1 flex">
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => { setMode(m); setErr('') }}
              className={`flex-1 py-2.5 rounded-[20px] font-bold text-sm transition-colors ${mode === m ? 'bg-white text-navy' : 'text-muted'}`}
            >
              {m === 'login' ? 'Einloggen' : 'Neu hier'}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted pl-1">Benutzername</span>
            <input
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={u}
              onChange={(e) => setU(e.target.value)}
              placeholder="z. B. Felix"
              className="h-14 rounded-2xl glass px-4 text-lg font-semibold outline-none focus:ring-2 ring-cyan placeholder:text-white/25"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted pl-1">Passwort {mode === 'register' && '(mind. 6 Zeichen)'}</span>
            <input
              name="password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={p}
              onChange={(e) => setP(e.target.value)}
              placeholder="••••••"
              className="h-14 rounded-2xl glass px-4 text-lg font-semibold outline-none focus:ring-2 ring-cyan placeholder:text-white/25"
            />
          </label>
          {err && <div role="alert" className="text-loss text-sm font-semibold px-1">{err}</div>}
          <motion.button
            whileTap={{ scale: 0.97 }}
            disabled={busy || !u || !p}
            className="mt-2 h-16 rounded-2xl btn-primary font-black text-lg disabled:opacity-50"
          >
            {busy ? '…' : mode === 'login' ? 'Los geht’s' : 'Account erstellen'}
          </motion.button>
        </form>
      </div>
      <div className="stripes h-1.5 rounded-full opacity-60 mb-6" />
    </div>
  )
}
