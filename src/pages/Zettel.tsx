import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { useAuth } from '../lib/auth'
import { errText, rpcT, supabase } from '../lib/supabase'
import { BottomNav, Page, Sheet, Toggle, TopBar, useToast } from '../components/ui'
import { Category, UPPER, kit, totals } from '../lib/scoring'
import { SERVER_17 } from '../lib/server'
import { ZPlayer, Zettel, allDone, canExtra, enter, extra, loadZettel, newZettel, payload, possible, saveZettel, undo } from '../lib/zettel'
import type { Profile } from '../lib/types'
import { fx } from '../lib/fx'

/** Kurzform fürs Feld, damit beim 6er niemand nachschlagen muss */
const SHORT: Partial<Record<Category, string>> = {
  twoPairs: '2+2', threePairs: '2+2+2', fullHouse: '3+2', villa: '3+3', tower: '4+2', smallStraight: '1–5', largeStraight: '2–6', fullStraight: '1–6',
  under10: '≤ 9', over33: '≥ 34', kniffel5: '5×', kniffel: '6×',
}

/** Zettel: am Tisch würfeln, am Handy eintragen */
export function ZettelPage() {
  const { profile } = useAuth()
  const [z, setZ] = useState<Zettel | null>(() => loadZettel(profile!.id))
  const update = (n: Zettel | null) => { setZ(n); saveZettel(n) }
  return z ? <Sheetboard z={z} set={update} /> : <><Setup onStart={update} /><BottomNav /></>
}

type Seat = Pick<ZPlayer, 'id' | 'name' | 'guest'>

function Setup({ onStart }: { onStart: (z: Zettel) => void }) {
  const { profile } = useAuth()
  const me = profile!.id
  const [six, setSix] = useState(false)
  const [extraBonus, setExtraBonus] = useState(true)
  const [seats, setSeats] = useState<Seat[]>([{ id: me, name: profile!.display_name, guest: false }])
  const [guest, setGuest] = useState('')
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Seat[]>([])
  const [recent, setRecent] = useState<Seat[]>([])

  useEffect(() => {
    if (!SERVER_17) return
    supabase.rpc('player_stats').then(({ data }) =>
      setRecent(((data?.opponents ?? []) as { id: string; name: string }[]).slice(0, 6).map((o) => ({ id: o.id, name: o.name, guest: false }))))
  }, [])
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('profiles').select('*').ilike('username', `%${q.trim().toLowerCase()}%`).eq('is_bot', false).neq('id', me).limit(6)
      setFound(((data as Profile[]) ?? []).map((p) => ({ id: p.id, name: p.display_name, guest: false })))
    }, 250)
    return () => clearTimeout(t)
  }, [q, me])

  const full = seats.length >= 8
  const accounts = seats.filter((s) => !s.guest).length
  const add = (s: Seat) => { if (!full && !seats.some((x) => x.id === s.id)) setSeats([...seats, s]) }
  const addGuest = () => { add({ id: `g${Date.now()}`, name: guest.trim() || `Gast ${seats.filter((s) => s.guest).length + 1}`, guest: true }); setGuest('') }
  const up = (i: number) => setSeats((s) => s.map((x, j) => (j === i - 1 ? s[i] : j === i ? s[i - 1] : x)))
  const options = (q.trim().length >= 2 ? found : recent).filter((f) => !seats.some((s) => s.id === f.id))

  return (
    <Page>
      <TopBar title="📝 Zettel" />
      <div className="px-4 flex flex-col gap-3" data-testid="zettel-setup">
        <p className="text-sm text-muted">Ihr würfelt am Tisch, das Handy ist der Block. Einer trägt für alle ein – auch ohne Netz.</p>
        <div className="grid grid-cols-2 gap-2">
          {[{ v: false, t: 'Kniffel', d: '5 Würfel · 13 Felder' }, { v: true, t: '6er-Kniffel', d: '6 Würfel · 23 Felder' }].map((o) => (
            <button key={o.t} type="button" onClick={() => setSix(o.v)} data-testid={`zettel-${o.v ? 'six' : 'classic'}`}
              className={`rounded-2xl p-3 text-left border-2 ${six === o.v ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>
              <div className="font-black">🎲 {o.t}</div><div className="text-[11px] text-muted">{o.d}</div>
            </button>
          ))}
        </div>
        {!six && <div className="glass rounded-2xl px-4"><Toggle on={extraBonus} onChange={setExtraBonus} label="Extra-Kniffel-Bonus" hint="Jeder weitere Kniffel +100" /></div>}

        <div className="glass rounded-2xl p-3 flex flex-col gap-2">
          <div className="text-sm font-bold">Wer spielt mit? <span className="text-[11px] text-muted font-normal">· in Wurf-Reihenfolge, bis 8</span></div>
          {seats.map((s, i) => (
            <div key={s.id} className="flex items-center gap-2 h-12 rounded-xl bg-white/8 pl-3 pr-1" data-testid="zettel-seat">
              <span className="font-mono text-muted text-sm w-4">{i + 1}</span>
              <span className="flex-1 min-w-0 truncate font-bold">{s.name}{s.id === me ? ' (du)' : ''}</span>
              {s.guest && <span className="text-[10px] font-black text-muted">GAST</span>}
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
          {SERVER_17 && !full && accounts < 6 && <>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kumpel mit Account suchen…" autoCapitalize="none" data-testid="zettel-search"
              className="h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
            <div className="flex flex-wrap gap-2">
              {options.map((f) => <button key={f.id} type="button" onClick={() => { add(f); setQ('') }} data-testid={`zettel-pick-${f.name}`} className="h-12 px-4 rounded-xl bg-cyan/15 border border-cyan/40 font-bold">+ {f.name}</button>)}
            </div>
          </>}
          <div className="text-[11px] text-muted leading-snug">
            {!SERVER_17 ? 'Mitspieler mit Account und die Wertung für die Statistik kommen in Kürze.'
              : accounts > 1 ? 'Zählt wie ein normales Spiel (Statistik, XP, Coins), sobald ein Mitspieler am Ende kurz bestätigt.'
              : 'Nur mit Gästen: zählt für deine Statistik, aber ohne Coins und XP.'}
          </div>
        </div>
        <motion.button whileTap={{ scale: 0.97 }} onClick={() => onStart(newZettel(six, extraBonus, seats))} data-testid="zettel-start"
          className="h-14 rounded-2xl btn-primary font-black text-lg">Zettel anlegen</motion.button>
      </div>
    </Page>
  )
}

function Sheetboard({ z, set }: { z: Zettel; set: (z: Zettel | null) => void }) {
  const { profile } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const k = kit(z.rules)
  const p = z.players[z.cur]
  const [open, setOpen] = useState<Category | null>(null)
  const [strike, setStrike] = useState(false)
  const [table, setTable] = useState(false)
  const [menu, setMenu] = useState(false)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const finished = allDone(z)
  const [result, setResult] = useState(finished)
  const t = totals(p.scores, p.bonus, z.rules)
  const accounts = z.players.filter((x) => !x.guest).length

  const put = (c: Category, pts: number | null) => {
    const n = enter(z, c, pts)
    set(n); setOpen(null); setStrike(false)
    if (pts === null) fx.hold()
    else if ((c === 'kniffel' || c === 'kniffel5') && pts > 0) fx.kniffel()
    else if (pts > 0) fx.score()
    else fx.zero()
    if (allDone(n)) { setResult(true); if (!finished) fx.win() }
  }
  const tap = (c: Category) => {
    if (p.scores[c] !== undefined) return setOpen(c) // Korrektur
    if (strike) return put(c, 0)
    const v = possible(c, z.rules)
    if (v.length === 1) return put(c, v[0]) // feste Punktzahl: ein Tipp genügt
    fx.hold(); setOpen(c)
  }
  const save = async () => {
    setBusy(true)
    const { error } = await rpcT<string>('paper_submit', payload(z), 15000)
    setBusy(false)
    if (error) { toast(error.network ? 'Kein Netz – Zettel bleibt hier gespeichert, versuch’s gleich nochmal' : errText(error), 'error'); return }
    toast(accounts > 1 ? 'Abgeschickt! Zählt, sobald ein Mitspieler bestätigt 📝' : 'In deiner Statistik gespeichert 📊', 'good')
    set(null)
    nav('/')
  }
  const again = () => { set(newZettel(z.rules.variant === 'six', z.rules.extraBonus, z.players)); setResult(false) }

  const tile = (c: Category) => {
    const v = p.scores[c]
    const fixed = possible(c, z.rules).length === 1
    const up = UPPER.includes(c)
    return (
      <motion.button key={c} type="button" whileTap={{ scale: 0.95 }} onClick={() => tap(c)} data-testid={`z-${c}`}
        aria-label={`${k.labels[c]}${v !== undefined ? `: ${v}` : ''}`}
        className={`h-12 rounded-xl px-3 flex items-center gap-1 text-left ${v !== undefined ? 'bg-black/25' : strike ? 'bg-loss/20 ring-1 ring-loss/60' : 'bg-hertha-light/35 ring-1 ring-white/20'}`}>
        <span className={`flex-1 min-w-0 truncate font-bold ${up ? 'text-[15px]' : 'text-[13px]'} ${v !== undefined ? 'text-muted' : ''}`}>{k.labels[c]}{z.rules.variant === 'six' && SHORT[c] && <span className="ml-1.5 text-[11px] font-semibold text-white/50">{SHORT[c]}</span>}</span>
        <span className={`font-mono font-black text-lg ${v === undefined ? 'text-white/30 text-sm' : v === 0 ? 'text-white/40' : c === 'kniffel' || c === 'kniffel5' ? 'text-gold' : 'text-white'}`}>
          {v === undefined ? (fixed ? possible(c, z.rules)[0] : '') : v === 0 ? '–' : v}
        </span>
      </motion.button>
    )
  }

  const values = open ? possible(open, z.rules) : []
  const upNo = open ? UPPER.indexOf(open) + 1 : 0
  const sorted = useMemo(() => [...z.players].map((x) => ({ ...x, total: totals(x.scores, x.bonus, z.rules).total })).sort((a, b) => b.total - a.total), [z])

  return (
    <div className="h-dvh max-w-md mx-auto flex flex-col" data-testid="zettel">
      <TopBar back="/" title={<span className="text-base">📝 {z.rules.variant === 'six' ? '6er-Kniffel' : 'Kniffel'}</span>}
        right={<div className="flex gap-1.5">
          <button type="button" onClick={() => setTable(true)} data-testid="z-table" className="h-12 px-4 rounded-full glass font-black text-sm">Tabelle</button>
          <button type="button" onClick={() => { setSure(false); setMenu(true) }} aria-label="Menü" data-testid="z-menu" className="w-12 h-12 rounded-full glass font-black">⋯</button>
        </div>} />

      {/* Spieler: tippen = dran */}
      <div className="px-3 pb-2 flex gap-2 overflow-x-auto no-scrollbar shrink-0">
        {z.players.map((x, i) => (
          <button key={x.id} type="button" onClick={() => { set({ ...z, cur: i }); setStrike(false) }} data-testid={`z-player-${i}`} aria-pressed={i === z.cur}
            className={`flex-1 min-w-[84px] h-14 rounded-2xl px-2 text-center ${i === z.cur ? 'bg-white text-navy' : 'glass'}`}>
            <span className={`block text-[11px] font-bold truncate ${i === z.cur ? '' : 'text-muted'}`}>{x.name}</span>
            <span className="block font-mono font-black text-lg leading-none">{totals(x.scores, x.bonus, z.rules).total}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-1.5">{UPPER.map(tile)}</div>
        <div className="flex items-center gap-2 px-1 text-[11px] font-bold text-muted">
          <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden"><div style={{ width: `${Math.min(100, (t.upper / k.threshold) * 100)}%` }} className={`h-full rounded-full ${t.bonus ? 'bg-win' : 'bg-hertha-light'}`} /></div>
          <span className={t.bonus ? 'text-win' : ''}>{t.bonus ? `Bonus +${k.bonus} ✓` : `noch ${k.threshold - t.upper} bis Bonus`}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">{k.lower.map(tile)}</div>
        {canExtra(z) && (
          <button type="button" onClick={() => { set(extra(z)); fx.kniffel() }} data-testid="z-extra" className="h-12 rounded-xl border-2 border-gold/60 text-gold font-black">
            Noch ein Kniffel: +100{p.bonus ? ` (schon +${p.bonus})` : ''}
          </button>
        )}
      </div>

      {/* Daumenzone */}
      <div className="shrink-0 px-3 pt-2 pb-safe flex gap-2">
        <button type="button" disabled={!z.undo.length} onClick={() => { set(undo(z)); setStrike(false); fx.hold() }} data-testid="z-undo" className="flex-1 h-14 rounded-2xl glass font-black disabled:opacity-30">↩ Zurück</button>
        {finished
          ? <button type="button" onClick={() => setResult(true)} data-testid="z-result" className="flex-1 h-14 rounded-2xl btn-gold font-black">Ergebnis 🏆</button>
          : <button type="button" onClick={() => setStrike(!strike)} data-testid="z-strike" aria-pressed={strike} className={`flex-1 h-14 rounded-2xl font-black ${strike ? 'bg-loss text-white' : 'glass'}`}>{strike ? 'Welches Feld?' : '✕ Streichen'}</button>}
      </div>

      {/* Wert antippen = eingetragen */}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? `${p.name} · ${k.labels[open]}` : ''}>
        <div className={`grid gap-2 ${values.length > 12 ? 'grid-cols-6' : 'grid-cols-3'}`} data-testid="z-values">
          {values.map((v) => (
            <button key={v} type="button" onClick={() => open && put(open, v)} data-testid={`z-val-${v}`}
              className={`rounded-xl font-mono font-black ${values.length > 12 ? 'h-12 text-lg' : 'h-16 text-2xl'} ${open && p.scores[open] === v ? 'bg-gold text-night' : 'bg-white/12'}`}>
              {v}{upNo > 0 && <span className="block text-[11px] font-sans font-bold opacity-60">{v / upNo}× {upNo}</span>}
            </button>
          ))}
        </div>
        <div className="flex gap-2 mt-3">
          <button type="button" onClick={() => open && put(open, 0)} data-testid="z-val-0" className="flex-1 h-14 rounded-2xl border border-loss/50 text-loss font-black">Streichen (0)</button>
          {open && p.scores[open] !== undefined && <button type="button" onClick={() => put(open, null)} data-testid="z-clear" className="flex-1 h-14 rounded-2xl bg-white/10 font-black">Feld leeren</button>}
        </div>
      </Sheet>

      <Sheet open={table} onClose={() => setTable(false)} title="Alle auf einen Blick">
        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full text-sm">
            <thead><tr><th />{z.players.map((x) => <th key={x.id} className="px-1.5 pb-1 font-bold text-[11px] max-w-[64px] truncate">{x.name}</th>)}</tr></thead>
            <tbody className="font-mono">
              {k.cats.map((c) => (
                <tr key={c} className="border-t border-white/8">
                  <td className="font-sans py-1 pr-2 whitespace-nowrap text-muted">{k.labels[c]}</td>
                  {z.players.map((x) => <td key={x.id} className="text-center px-1.5">{x.scores[c] === 0 ? '–' : x.scores[c] ?? ''}</td>)}
                </tr>
              ))}
              {([['Bonus', (x: ZPlayer) => totals(x.scores, x.bonus, z.rules).bonus + x.bonus], ['Gesamt', (x: ZPlayer) => totals(x.scores, x.bonus, z.rules).total]] as const).map(([l, f]) => (
                <tr key={l} className="border-t border-white/25 font-black"><td className="font-sans py-1.5">{l}</td>{z.players.map((x) => <td key={x.id} className="text-center">{f(x)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sheet>

      <Sheet open={menu} onClose={() => setMenu(false)} title="Zettel">
        <p className="text-sm text-muted mb-3">Der Zettel bleibt auf diesem Handy gespeichert, auch wenn du die App schließt.</p>
        <button type="button" data-testid="z-discard" onClick={() => { if (!sure) setSure(true); else { set(null); toast('Zettel weggeworfen') } }}
          className={`w-full h-14 rounded-2xl font-black ${sure ? 'bg-loss text-white' : 'border border-loss/50 text-loss'}`}>
          {sure ? 'Wirklich wegwerfen? Nochmal tippen' : 'Zettel wegwerfen'}
        </button>
      </Sheet>

      <AnimatePresence>
        {result && finished && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-night/90 backdrop-blur-md overflow-y-auto" data-testid="z-final">
            <div className="min-h-full grid place-items-center px-6 py-8"><div className="w-full max-w-sm glass rounded-[28px] p-6 text-center">
              <div className="text-3xl font-black italic text-gold">
                {sorted.length > 1 && sorted[0].total === sorted[1].total ? 'Unentschieden!' : sorted[0].id === profile!.id ? 'SIEG! 🏆' : `${sorted[0].name} gewinnt`}
              </div>
              <div className="flex flex-col gap-2 mt-4">
                {sorted.map((x) => (
                  <div key={x.id} className={`rounded-2xl p-3 flex items-center gap-3 ${x.total === sorted[0].total ? 'bg-gold/15 border border-gold/40' : 'bg-white/5'}`}>
                    <span>{x.total === sorted[0].total ? '👑' : '🎲'}</span>
                    <span className="flex-1 min-w-0 truncate text-left font-bold">{x.name}</span>
                    <span className="font-mono text-2xl font-black">{x.total}</span>
                  </div>
                ))}
              </div>
              {SERVER_17 && <button type="button" disabled={busy} onClick={save} data-testid="z-save" className="w-full h-14 mt-5 rounded-2xl btn-primary font-black text-lg disabled:opacity-50">{busy ? 'Speichert…' : 'Speichern & werten'}</button>}
              <button type="button" onClick={() => setResult(false)} className="w-full h-12 mt-2 rounded-2xl bg-white/10 font-bold">Nochmal draufschauen</button>
              <button type="button" onClick={again} data-testid="z-again" className="w-full h-12 mt-2 rounded-2xl bg-white/10 font-bold">{SERVER_17 ? 'Neue Runde (nicht speichern)' : 'Neue Runde, gleiche Leute'}</button>
              {!SERVER_17 && <button type="button" onClick={() => { set(null); nav('/') }} className="w-full h-12 mt-2 text-muted font-bold">Fertig</button>}
            </div></div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
