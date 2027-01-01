import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { Page, TopBar } from '../../components/ui'
import { ZPlayer, Zettel, newZettel } from '../../lib/zettel'
import { ExtraToggle, loadRules, loadSixExtra } from '../match/rulesStore'
import { SecretToggle } from '../../components/ZettelSettings'
import { useSecret } from '../../lib/secret'
import { findPlayers, loadMates } from '../../lib/friends'

type Seat = Pick<ZPlayer, 'id' | 'name' | 'guest'>

/** Kommt man vom Herausfordern oder aus dem Saal, sind Spiel und Kumpel schon gewählt */
export interface ZettelStart { six?: boolean; seats?: { id: string; name: string }[] }

export function Setup({ onStart }: { onStart: (z: Zettel) => void }) {
  const start = (useLocation().state ?? {}) as ZettelStart
  const { profile } = useAuth()
  const me = profile!.id
  const [six, setSix] = useState(!!start.six)
  const [extra, setExtra] = useState({ classic: loadRules().extraBonus, six: loadSixExtra() })
  const extraBonus = six ? extra.six : extra.classic
  const [seats, setSeats] = useState<Seat[]>([{ id: me, name: profile!.display_name, guest: false }, ...(start.seats ?? []).map(({ id, name }) => ({ id, name, guest: false }))])
  const secret = useSecret()
  const [name, setName] = useState('')
  const [guest, setGuest] = useState('')
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Seat[]>([])
  const [recent, setRecent] = useState<Seat[]>([])

  useEffect(() => {
    loadMates(6).then((ms) => setRecent(ms.map((o) => ({ id: o.id, name: o.name, guest: false }))))
  }, [])
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      setFound((await findPlayers(q, me, 6)).map((p) => ({ ...p, guest: false })))
    }, 250)
    return () => clearTimeout(t)
  }, [q, me])

  const full = seats.length >= 8
  const accounts = seats.filter((s) => !s.guest).length
  const add = (s: Seat) => { if (!full && !seats.some((x) => x.id === s.id)) setSeats([...seats, s]) }
  const newGuest = (): Seat => ({ id: `g${Date.now()}`, name: guest.trim() || `Gast ${seats.filter((s) => s.guest).length + 1}`, guest: true })
  const addGuest = () => { add(newGuest()); setGuest('') }
  const rename = (id: string, name: string) => setSeats((s) => s.map((x) => (x.id === id ? { ...x, name } : x)))
  /** Getippter, aber noch nicht mit „+ Gast“ bestätigter Name zählt mit; leere Namen bekommen „Gast“ */
  const begin = () => {
    const all = guest.trim() && !full ? [...seats, newGuest()] : seats
    onStart(newZettel(six, extraBonus, all.map((s, i) => ({ ...s, name: s.name.trim() || `Gast ${i}` })), name, secret && all.length > 1))
  }
  const up = (i: number) => setSeats((s) => s.map((x, j) => (j === i - 1 ? s[i] : j === i ? s[i - 1] : x)))
  const options = (q.trim().length >= 2 ? found : recent).filter((f) => !seats.some((s) => s.id === f.id))

  return (
    <Page>
      <TopBar back title="📝 Neuer Zettel" />
      <div className="px-4 flex flex-col gap-3" data-testid="zettel-setup">
        <div className="grid grid-cols-2 gap-2">
          {[{ v: false, t: 'Kniffel', d: '5 Würfel · 13 Felder' }, { v: true, t: '6er-Kniffel', d: '6 Würfel · 22 Felder' }].map((o) => (
            <button key={o.t} type="button" onClick={() => setSix(o.v)} data-testid={`zettel-${o.v ? 'six' : 'classic'}`}
              className={`rounded-2xl p-3 text-left border-2 ${six === o.v ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>
              <div className="font-black">🎲 {o.t}</div><div className="text-sm text-muted">{o.d}</div>
            </button>
          ))}
        </div>
        <div className="glass rounded-2xl px-4 divide-y divide-white/10"><ExtraToggle six={six} on={extraBonus} onChange={(v) => setExtra(six ? { ...extra, six: v } : { ...extra, classic: v })} /><SecretToggle /></div>

        <div className="glass rounded-2xl p-3 flex flex-col gap-2">
          <div className="text-base font-bold">Wer spielt mit?</div>
          {seats.map((s, i) => (
            <div key={s.id} className="flex items-center gap-2 h-12 rounded-xl bg-white/8 pl-3 pr-1" data-testid="zettel-seat">
              <span className="font-mono text-muted text-sm w-4">{i + 1}</span>
              {s.guest
                ? <input value={s.name} onChange={(e) => rename(s.id, e.target.value)} onFocus={(e) => e.target.select()} maxLength={14} aria-label="Name vom Gast ändern" data-testid="zettel-guest-name"
                    className="flex-1 min-w-0 h-12 rounded-lg bg-white/10 px-2 text-base font-bold outline-none focus:ring-2 ring-cyan" />
                : <span className="flex-1 min-w-0 truncate font-bold">{s.name}{s.id === me ? ' (du)' : ''}</span>}
              {i > 0 && <button type="button" onClick={() => up(i)} aria-label={`${s.name} nach oben`} className="w-12 h-12 font-black text-muted">↑</button>}
              {s.id !== me && <button type="button" onClick={() => setSeats(seats.filter((x) => x.id !== s.id))} aria-label={`${s.name} entfernen`} className="w-12 h-12 text-loss">✕</button>}
            </div>
          ))}
          {!full && (
            <form onSubmit={(e) => { e.preventDefault(); addGuest() }} className="flex gap-2">
              <input value={guest} onChange={(e) => setGuest(e.target.value)} maxLength={14} placeholder="Name vom Gast" data-testid="zettel-guest"
                className="flex-1 min-w-0 h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
              <button className="h-12 px-4 rounded-xl bg-white/15 font-black" data-testid="zettel-add-guest">+ Gast</button>
            </form>
          )}
          {!full && accounts < 6 && <>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kumpel mit Account suchen…" autoCapitalize="none" data-testid="zettel-search"
              className="h-12 rounded-xl bg-white/10 px-3 text-base font-semibold outline-none focus:ring-2 ring-cyan" />
            <div className="flex flex-wrap gap-2">
              {options.map((f) => <button key={f.id} type="button" onClick={() => { add(f); setQ('') }} data-testid={`zettel-pick-${f.name}`} className="h-12 px-4 rounded-xl bg-cyan/15 border border-cyan/40 font-bold">+ {f.name}</button>)}
            </div>
          </>}
          <div className="text-sm text-muted leading-snug">
            {accounts > 1 ? 'Alle mit Account sehen denselben Zettel und können eintragen.'
              : 'Nur mit Gästen: ohne Coins und XP.'}
          </div>
        </div>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Name für den Zettel (optional), z. B. Stammtisch" data-testid="zettel-name" aria-label="Name für den Zettel"
          className="h-12 rounded-2xl glass px-4 text-base font-semibold outline-none focus:ring-2 ring-cyan" />
        <motion.button whileTap={{ scale: 0.97 }} onClick={begin} data-testid="zettel-start"
          className="h-14 rounded-2xl btn-primary font-black text-lg">Zettel anlegen</motion.button>
      </div>
    </Page>
  )
}
