import { useState } from 'react'
import { useAuth } from '../lib/auth'
import { errText, supabase } from '../lib/supabase'
import { disablePush, enablePush, pushState } from '../lib/push'
import { Toggle, useToast } from './ui'

function usePush() {
  const { profile } = useAuth()
  const uid = profile!.id
  const toast = useToast()
  const [state, setState] = useState(() => pushState(uid))
  const [busy, setBusy] = useState(false)
  const set = async (on: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      if (on) {
        const s = await enablePush(uid)
        setState(s)
        if (s === 'on') toast('Alles klar, ich sag dir Bescheid 🔔', 'good')
        else if (s === 'denied') toast('Nachrichten sind im Handy blockiert', 'error')
      } else { await disablePush(uid); setState(pushState(uid)) }
    } catch (e) { toast(`Hat nicht geklappt: ${errText(e)}`, 'error') } finally { setBusy(false) }
  }
  return { state, set, busy, toast }
}

/** Profil */
export function PushSettings() {
  const { state, set, busy, toast } = usePush()
  const test = async () => {
    const { error } = await supabase.rpc('push_test')
    if (error) toast(errText(error), 'error')
    else toast('Unterwegs – kommt gleich als Nachricht')
  }
  if (state === 'unsupported') return <Hint>Dieser Browser kann leider keine Push-Nachrichten.</Hint>
  if (state === 'install') return <Hint>Auf dem iPhone gehen Nachrichten erst als App: Teilen-Symbol → „Zum Home-Bildschirm“, dann von dort öffnen und hier anschalten.</Hint>
  if (state === 'denied') return <Hint>Nachrichten sind blockiert. Erlaube sie in den Handy-Einstellungen für diese App bzw. Seite und öffne sie neu.</Hint>
  return (
    <div data-testid="push-settings">
      <Toggle on={state === 'on'} onChange={set} label="Push-Nachrichten" hint={busy ? 'Moment…' : 'Du bist dran, Herausforderungen, Kumpel-Anfragen'} />
      {state === 'on' && <button type="button" onClick={test} data-testid="push-test" className="w-full h-12 mb-3 rounded-xl bg-white/10 font-bold">Probe-Nachricht schicken</button>}
    </div>
  )
}
const Hint = ({ children }: { children: string }) => (
  <div className="py-3" data-testid="push-settings"><div className="font-semibold">Push-Nachrichten</div><div className="text-xs text-muted">{children}</div></div>
)

/** Startseite: einmal anbieten */
const KEY = 'push-karte'
export function PushCard() {
  const { state, set, busy } = usePush()
  const [gone, setGone] = useState(() => { try { return !!localStorage.getItem(KEY) } catch { return true } })
  const close = () => { setGone(true); try { localStorage.setItem(KEY, '1') } catch { /* egal */ } }
  if (gone || (state !== 'off' && state !== 'install')) return null
  return (
    <div className="glass rounded-2xl p-3 flex items-center gap-3" data-testid="push-card">
      <span className="text-2xl">🔔</span>
      <div className="flex-1 min-w-0 text-sm">
        <div className="font-black">Bescheid sagen, wenn du dran bist?</div>
        <div className="text-muted text-xs leading-snug">{state === 'install' ? 'Erst als App: Teilen-Symbol → „Zum Home-Bildschirm“, dann im Profil anschalten.' : 'Auch wenn die App zu ist.'}</div>
      </div>
      {state === 'off' && <button type="button" disabled={busy} onClick={() => set(true)} data-testid="push-on" className="h-12 px-4 rounded-xl btn-primary font-black disabled:opacity-40">{busy ? '…' : 'Ja'}</button>}
      <button type="button" onClick={close} aria-label="Schließen" data-testid="push-card-close" className="w-12 h-12 -m-1 text-muted">✕</button>
    </div>
  )
}
