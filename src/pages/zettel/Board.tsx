import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { Sheet, TopBar, useToast } from '../../components/ui'
import { Category, UPPER, kit, totals } from '../../lib/scoring'
import { extraPts } from '../../lib/scoring'
import { Filter, Zettel, allDone, canExtra, enter, extra, inFilter, loadInput, newZettel, outdated, possible, rename, undo, zettelTitle } from '../../lib/zettel'
import type { ZettelStore } from '../../lib/zettelStore'
import { Mate, loadMates } from '../../lib/friends'
import { OnlineDot } from '../../components/Friends'
import { InputSettings, RoundSecret } from '../../components/ZettelSettings'
import { useSecret } from '../../lib/secret'
import { fx } from '../../lib/fx'
import { hasSoelden, kniffelParty, prepareSong } from '../../lib/song'
import { useLongPress } from '../../lib/press'
import { Group, groupsOf } from './groups'
import { FilterBar, Keypad, ZettelTable } from './parts'
import { ZettelList } from './ZettelPage'

/** So lange bleibt ein neuer Eintrag sichtbar, bevor der Nächste dran ist */
const SHOW_MS = 1000
/** So lange warten wir nach einem Tipp, ob noch ein zweiter kommt (Doppeltippen = streichen) */
const DOUBLE_MS = 280
const VIEW_KEY = 'kniffel-zettel-ansicht'

export function Board({ z, store }: { z: Zettel; store: ZettelStore }) {
  const { profile } = useAuth()
  const tirol = hasSoelden(profile)
  const me = profile!.id
  const nav = useNavigate()
  const toast = useToast()
  const k = kit(z.rules)
  const six = z.rules.variant === 'six'
  /** Angetippter Spieler, sonst wer dran ist */
  const [look, setLook] = useState<string | null>(null)
  /** Gerade eingetragen: Feld leuchtet, solange keine weitere Eingabe */
  const [flash, setFlash] = useState<{ p: string; c: Category } | null>(null)
  const lock = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const at = (id: string | null | undefined) => { const i = z.players.findIndex((x) => x.id === id); return i < 0 ? null : i }
  const cur = at(flash?.p) ?? at(look) ?? z.cur
  const p = z.players[cur]
  const [open, setOpen] = useState<{ c: Category; p: string } | null>(null)
  /** Rückfrage „wirklich streichen?“ */
  const [ask, setAsk] = useState<{ c: Category; p: string } | null>(null)
  const tapped = useRef<{ c: Category; p: string; t: ReturnType<typeof setTimeout> } | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  /** Ansicht: ein Spieler oder alle nebeneinander. Bleibt gemerkt */
  const [table, setTableState] = useState(() => { try { return localStorage.getItem(VIEW_KEY) === 'table' } catch { return false } })
  const setTable = (t: boolean) => { setTableState(t); try { localStorage.setItem(VIEW_KEY, t ? 'table' : 'one') } catch { /* egal */ } }
  const [menu, setMenu] = useState(false)
  const [swap, setSwap] = useState(false)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const finished = allDone(z)
  const [result, setResult] = useState(finished)
  /** Punktestand bleibt geheim, bis alle fertig sind */
  const secret = useSecret(z.rules) && (!finished || !!flash) && z.players.length > 1
  const t = totals(p.scores, p.bonus, z.rules)
  const accounts = z.players.filter((x) => !x.guest).length

  const forget = () => { if (tapped.current) clearTimeout(tapped.current.t); tapped.current = null }
  useEffect(() => () => { clearTimeout(timer.current); forget() }, [])

  const hold = (id: string, c: Category, after?: () => void) => {
    lock.current = true
    setFlash({ p: id, c })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { lock.current = false; setFlash(null); after?.() }, SHOW_MS)
  }

  // Der Kumpel trägt auf seinem Handy ein: hier genauso kurz zeigen, dann weiter
  const before = useRef({ z, cur })
  useLayoutEffect(() => {
    const old = before.current
    before.current = { z, cur }
    if (lock.current || open || ask || old.z.players === z.players) return
    const news = z.players.flatMap((x) => {
      const o = old.z.players.find((y) => y.id === x.id)
      return o ? k.cats.filter((c) => x.scores[c] !== undefined && x.scores[c] !== o.scores[c]).map((c) => ({ p: x.id, c })) : []
    })
    if (news.length === 1 && news[0].p === old.z.players[old.cur]?.id) hold(news[0].p, news[0].c)
  })

  useEffect(() => { prepareSong(tirol) }, [tirol])
  const put = (c: Category, pts: number | null, id: string) => {
    const i = at(id)
    if (lock.current || i === null) return
    const n = enter(z, c, pts, i)
    const isNew = z.players[i].scores[c] === undefined
    lock.current = pts !== null
    store.change(z.id, (x) => { const j = x.players.findIndex((y) => y.id === id); return j < 0 ? x : enter(x, c, pts, j) })
    setOpen(null); setAsk(null)
    if (pts === null) { setLook(id); fx.hold(); return }
    if (c === 'kniffel' && pts > 0) kniffelParty(z.rules.variant === 'six', tirol)
    else if (c === 'kniffel5' && pts > 0) fx.kniffel()
    else if (pts > 0) fx.score()
    else fx.zero()
    const end = allDone(n)
    // Neuer Eintrag → der Nächste ist dran; Korrektur bleibt beim Spieler
    hold(id, c, () => { setLook(isNew ? null : id); if (end) { setResult(true); if (!finished) fx.win() } })
  }
  /** Ein Tipp: Korrektur, feste Punktzahl eintragen oder Eingabe öffnen */
  const single = useRef<(c: Category, id: string) => void>(() => {})
  single.current = (c, id) => {
    const x = z.players.find((y) => y.id === id)
    if (lock.current || !x) return
    const v = possible(c, z.rules)
    if (x.scores[c] === undefined && v.length === 1) return put(c, v[0], id)
    fx.hold(); setOpen({ c, p: id })
  }
  const tap = (c: Category, id = p.id) => {
    if (lock.current) return
    const last = tapped.current
    if (last?.c === c && last.p === id) {
      if (z.players.find((x) => x.id === id)?.scores[c] !== undefined) return // schon ausgefüllt: Doppeltippen streicht nichts
      forget(); fx.hold(); setAsk({ c, p: id })
      return
    }
    if (last) return // erster Tipp gilt: er darf nicht verloren gehen, nur weil gleich das nächste Feld kommt
    tapped.current = { c, p: id, t: setTimeout(() => { tapped.current = null; single.current(c, id) }, DOUBLE_MS) }
  }
  /** Offenes Feld lange gedrückt: gleiche Rückfrage wie beim Doppeltippen */
  const held = useRef<(c: Category, id: string) => void>(() => {})
  held.current = (c, id) => {
    if (lock.current || open || ask || z.players.find((x) => x.id === id)?.scores[c] !== undefined) return
    forget(); fx.hold(); setAsk({ c, p: id })
  }
  const press = useLongPress()
  const pick = (id: string) => { if (!lock.current && !tapped.current) setLook(id) }
  const strike = () => {
    if (!ask) return
    // Hat der Kumpel das Feld inzwischen ausgefüllt, bleibt sein Eintrag stehen
    if (z.players.find((x) => x.id === ask.p)?.scores[ask.c] !== undefined) { setAsk(null); toast('Das Feld ist inzwischen ausgefüllt'); return }
    put(ask.c, 0, ask.p)
  }
  const save = async () => {
    setBusy(true)
    const err = await store.finish(z)
    setBusy(false)
    if (err) { toast(err, 'error'); return }
    toast(accounts > 1 ? 'Abgeschickt! Zählt, sobald ein Mitspieler bestätigt 📝' : 'In deiner Statistik gespeichert 📊', 'good')
    nav('/')
  }
  const modernize = async () => {
    setBusy(true)
    const err = await store.modernize(z)
    setBusy(false)
    if (err) toast(err, 'error')
    else toast('Umgerechnet auf die aktuellen Regeln', 'good')
  }
  const drop = async () => {
    setBusy(true)
    const err = await store.drop(z)
    setBusy(false)
    if (err) { toast(err, 'error'); return false }
    return true
  }
  const again = async () => {
    const n = newZettel(six, z.rules.extraBonus, z.players, z.name, !!z.rules.secret)
    if (!(await drop())) return
    store.add(n)
    nav(`/zettel/${n.id}`, { replace: true })
  }

  const tile = (c: Category, g: Group, wide: boolean) => {
    const v = p.scores[c]
    const vals = possible(c, z.rules)
    const hot = flash?.c === c && flash.p === p.id
    const gold = g.id === 'kniffel'
    const state = v === undefined ? 'open' : v === 0 ? 'struck' : 'filled'
    return (
      <motion.button key={c} type="button" whileTap={flash ? undefined : { scale: 0.95 }} onClick={() => tap(c)} {...(v === undefined ? press(() => held.current(c, p.id)) : {})} data-testid={`z-${c}`} data-flash={hot ? '1' : undefined} data-state={state}
        animate={{ scale: hot ? [1, 1.06, 1] : 1 }}
        aria-label={`${k.labels[c]}${v !== undefined ? `: ${v === 0 ? 'gestrichen' : v}` : ''}`}
        className={`relative overflow-hidden min-h-14 rounded-xl pl-4 pr-3 flex items-center gap-1 text-left ${wide ? 'col-span-2' : ''} ${hot ? (v === 0 ? 'bg-loss text-white' : 'bg-white text-navy shadow-[0_0_24px_rgba(255,255,255,.55)]') : v !== undefined ? 'bg-black/40' : `ring-1 ring-inset ${g.open}`}`}>
        <span className={`absolute left-0 inset-y-0 w-1.5 ${state === 'struck' ? 'bg-loss/60' : g.bar}`} />
        <span className={`flex-1 min-w-0 leading-tight font-bold text-base ${hot || state === 'open' ? '' : state === 'struck' ? 'text-white/45 line-through' : 'text-white/75'}`}>{k.labels[c]}</span>
        <span className={`font-mono font-black ${v === undefined ? `text-base ${gold ? 'opacity-70' : 'text-white/60'}` : hot ? 'text-xl' : v === 0 ? 'text-lg text-loss' : `text-xl ${g.text}`}`}>
          {v === undefined ? (vals.length === 1 ? vals[0] : '') : v === 0 ? '✕' : v}
        </span>
      </motion.button>
    )
  }
  // Das frische Feld bleibt trotz Filter stehen, bis der Nächste dran ist
  const show = (cs: Category[]) => cs.filter((c) => (flash?.c === c && flash.p === p.id) || inFilter(filter, p.scores[c] !== undefined))
  const [upper, ...lower] = groupsOf(z.rules)
  const block = (g: Group) => {
    const cs = show(g.cats)
    // Ungerade Anzahl: das letzte Feld geht über die ganze Breite, damit keine Lücke bleibt
    return cs.length > 0 && <div key={g.id} className="grid grid-cols-2 gap-1.5" data-testid={`z-group-${g.id}`}>{cs.map((c, i) => tile(c, g, cs.length % 2 === 1 && i === cs.length - 1))}</div>
  }
  const nothing = !show(k.cats).length

  const oc = open?.c
  const op = open ? z.players.find((x) => x.id === open.p) : undefined
  const values = oc ? possible(oc, z.rules) : []
  const upNo = oc ? UPPER.indexOf(oc) + 1 : 0
  const many = values.length > 12
  const sorted = useMemo(() => [...z.players].map((x) => ({ ...x, total: totals(x.scores, x.bonus, z.rules).total })).sort((a, b) => b.total - a.total), [z])
  const waiting = z.shared && (z.fresh || !!z.pending?.length)

  return (
    <div className="h-dvh max-w-md mx-auto flex flex-col" data-testid="zettel" data-locked={flash ? '1' : '0'}>
      <TopBar back="/" title={
        <button type="button" onClick={() => setSwap(true)} data-testid="z-switch" aria-label="Zettel wechseln" className="h-12 max-w-full text-left leading-tight flex flex-col justify-center">
          <span className="block text-lg truncate max-w-full">📝 {zettelTitle(z, me)} <span className="text-muted">▾</span></span>
          <span className="block text-[13px] font-semibold text-muted truncate" data-testid="z-sync">
            {six ? '6er-Kniffel' : 'Kniffel'}{z.shared ? (waiting ? ' · ⏳ wird geteilt' : ' · 👥 geteilt') : ''}{store.list.length > 1 ? ` · ${store.list.length} offen` : ''}
          </span>
        </button>}
        right={<div className="flex gap-1.5">
          <button type="button" onClick={() => { if (!lock.current && !tapped.current) setTable(!table) }} data-testid="z-table" className="h-12 px-4 rounded-full glass font-black text-base">{table ? 'Einzeln' : 'Tabelle'}</button>
          <button type="button" onClick={() => { setSure(false); setMenu(true) }} aria-label="Menü" data-testid="z-menu" className="w-12 h-12 rounded-full glass font-black">⋯</button>
        </div>} />

      {/* Spieler: tippen = eintragen für */}
      {!table && <div className="px-3 pb-2 flex gap-2 overflow-x-auto no-scrollbar shrink-0">
        {z.players.map((x, i) => (
          <button key={x.id} type="button" onClick={() => pick(x.id)} data-testid={`z-player-${i}`} aria-pressed={i === cur}
            className={`flex-1 min-w-[84px] h-14 rounded-2xl px-2 text-center ${i === cur ? 'bg-white text-navy' : 'glass'}`}>
            <span className={`block text-sm font-bold truncate ${i === cur ? '' : 'text-muted'}`}>{x.name}</span>
            <span className="block font-mono font-black text-xl leading-none">{secret ? '?' : totals(x.scores, x.bonus, z.rules).total}</span>
          </button>
        ))}
      </div>}

      {/* Filter bleibt immer stehen */}
      <div className="px-3 pb-2 shrink-0">
        <FilterBar value={filter} onChange={setFilter} prefix="z" />
        {outdated(z) && (
          <button type="button" disabled={busy || !!flash} onClick={modernize} data-testid="z-upgrade" className="w-full min-h-14 mt-2 px-3 py-2 rounded-2xl btn-gold font-black leading-tight disabled:opacity-50">
            Dieser Zettel hat noch {z.rules.v === 5 ? 'die alten Paare (4 + 2 zählt nicht als Drei Paare)' : z.rules.v === 4 ? 'die alten Straßen (Kleine erst ab 5 Würfeln)' : z.rules.v === 3 ? 'den alten Bonus (100 statt 45)' : 'die alten Punkte'}. Jetzt umrechnen
          </button>
        )}
      </div>

      {table ? <ZettelTable z={z} turn={cur} me={me} filter={filter} secret={secret} flash={flash} onTap={tap} onHold={(c, id) => held.current(c, id)} onPick={pick} /> : <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 pt-0.5 flex flex-col gap-3">
        {block(upper)}
        {/* Trennt oben und unten; bleibt beim Scrollen und bei jedem Filter sichtbar */}
        <div className="sticky top-0 z-10 shrink-0 h-11 rounded-xl bg-night border border-white/15 flex items-center gap-2 px-3 text-[15px] font-bold text-muted" data-testid="z-bonus">
          <span className="font-mono text-white">{t.upper}<span className="text-muted">/{k.threshold}</span></span>
          <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden"><div style={{ width: `${Math.min(100, (t.upper / k.threshold) * 100)}%` }} className={`h-full rounded-full transition-[width] ${t.bonus ? 'bg-win' : 'bg-hertha-light'}`} /></div>
          <span className={t.bonus ? 'text-win' : ''}>{t.bonus ? `Bonus +${k.bonus} ✓` : `noch ${k.threshold - t.upper}`}</span>
        </div>
        {lower.map(block)}
        {nothing && <div className="py-10 text-center text-muted font-semibold">Nichts mehr offen 🎉</div>}
      </div>}

      {/* Daumenzone */}
      {canExtra(z, cur) && <div className="shrink-0 px-3 pt-2"><button type="button" onClick={() => { if (!lock.current) { store.change(z.id, (x) => extra(x, cur)); kniffelParty(z.rules.variant === 'six', tirol) } }} data-testid="z-extra" className="w-full h-12 rounded-xl border-2 border-gold/60 text-gold font-black">
            {p.name}: noch ein {k.labels.kniffel} +{extraPts(z.rules)}{p.bonus ? ` (schon +${p.bonus})` : ''}
          </button></div>}
      <div className="shrink-0 px-3 pt-2 pb-safe flex gap-2">
        <button type="button" disabled={!z.undo.length || !!flash} onClick={() => { if (tapped.current) return; store.change(z.id, undo); setLook(null); fx.hold() }} data-testid="z-undo" className="flex-1 h-14 rounded-2xl glass font-black disabled:opacity-30">↩ Zurück</button>
        {finished && !flash && <button type="button" onClick={() => setResult(true)} data-testid="z-result" className="flex-1 h-14 rounded-2xl btn-gold font-black">Ergebnis 🏆</button>}
      </div>

      {/* Wert antippen oder eintippen */}
      <Sheet open={!!open} onClose={() => setOpen(null)} title={oc && op ? `${op.name} · ${k.labels[oc]}` : ''}>
        {oc && open && op && <>
          <p className="text-base text-muted mb-2">{k.hints[oc]}{oc === 'superChance' && ' · schon verdoppelt eintragen'}{op.scores[oc] !== undefined && ` · bisher ${op.scores[oc] === 0 ? 'gestrichen' : op.scores[oc]}`}</p>
          {values.length > 1 && loadInput(upNo ? 'upper' : 'lower') === 'keypad' ? <Keypad key={oc} values={values} onOk={(v) => put(oc, v, open.p)} /> : (
            <div className={`grid gap-2 ${many ? 'grid-cols-6' : 'grid-cols-3'}`} data-testid="z-values">
              {values.map((v) => (
                <button key={v} type="button" onClick={() => put(oc, v, open.p)} data-testid={`z-val-${v}`}
                  className={`rounded-xl font-mono font-black ${many ? 'h-12 text-xl' : 'h-16 text-2xl'} ${op.scores[oc] === v ? 'bg-gold text-night' : 'bg-white/12'}`}>
                  {v}{upNo > 0 && <span className="block text-sm font-sans font-bold opacity-70">{v / upNo}× {upNo}</span>}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2 mt-3">
            <button type="button" onClick={() => put(oc, 0, open.p)} data-testid="z-val-0" className="flex-1 h-14 rounded-2xl border border-loss/50 text-loss font-black">Streichen (0)</button>
            {op.scores[oc] !== undefined && <button type="button" onClick={() => put(oc, null, open.p)} data-testid="z-clear" className="flex-1 h-14 rounded-2xl bg-white/10 font-black">Feld leeren</button>}
          </div>
        </>}
      </Sheet>

      {/* Doppeltippen oder lange drücken: erst nachfragen, dann streichen */}
      <Sheet open={!!ask} onClose={() => setAsk(null)} title={ask ? `${k.labels[ask.c]} wirklich streichen?` : ''}>
        <p className="text-base text-muted mb-3">{z.players.find((x) => x.id === ask?.p)?.name} bekommt dort 0 Punkte.</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setAsk(null)} data-testid="z-strike-no" className="flex-1 h-14 rounded-2xl bg-white/10 font-black">Abbrechen</button>
          <button type="button" onClick={strike} data-testid="z-strike-yes" className="flex-1 h-14 rounded-2xl bg-loss text-white font-black">Streichen</button>
        </div>
      </Sheet>

      <Sheet open={swap} onClose={() => setSwap(false)} title="Deine Zettel">
        <ZettelList list={store.list} me={me} current={z.id} onPick={(x) => { setSwap(false); if (x.id !== z.id) nav(`/zettel/${x.id}`, { replace: true }) }} onNew={() => nav('/zettel/neu')} />
      </Sheet>

      <Sheet open={menu} onClose={() => setMenu(false)} title="Zettel">
        <div className="glass rounded-2xl px-3 mb-3"><RoundSecret rules={z.rules} boss={!z.shared || !z.owner || z.owner === me} by={z.players.find((x) => x.id === z.owner)?.name}
          onSet={async (on) => { const e = await store.secret(z, on); if (e) toast(e, 'error'); return !e }} /></div>
        <div className="glass rounded-2xl p-3 mb-3"><InputSettings /></div>
        <Guests z={z} store={store} />
        <Invite z={z} store={store} />
        <p className="text-sm text-muted my-3">Feld antippen = eintragen, doppelt antippen oder lange drücken = streichen.</p>
        <button type="button" data-testid="z-discard" disabled={busy} onClick={async () => { if (!sure) setSure(true); else if (await drop()) { toast('Zettel weggeworfen'); nav('/zettel', { replace: true }) } }}
          className={`w-full h-14 rounded-2xl font-black disabled:opacity-50 ${sure ? 'bg-loss text-white' : 'border border-loss/50 text-loss'}`}>
          {sure ? (z.shared && z.owner === me ? 'Für alle wegwerfen? Nochmal tippen' : 'Wirklich? Nochmal tippen') : z.shared && z.owner && z.owner !== me ? 'Bei mir ausblenden' : 'Zettel wegwerfen'}
        </button>
      </Sheet>

      <AnimatePresence>
        {result && finished && !flash && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 bg-night/90 overflow-y-auto" data-testid="z-final">
            <div className="min-h-full grid place-items-center px-6 py-8"><div className="w-full max-w-sm glass rounded-[28px] p-6 text-center">
              <div className="text-3xl font-black italic text-gold">
                {sorted.length > 1 && sorted[0].total === sorted[1].total ? 'Unentschieden!' : sorted[0].id === me ? 'SIEG! 🏆' : `${sorted[0].name} gewinnt`}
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
              <button type="button" disabled={busy} onClick={save} data-testid="z-save" className="w-full h-14 mt-5 rounded-2xl btn-primary font-black text-lg disabled:opacity-50">{busy ? 'Speichert…' : 'Speichern & werten'}</button>
              <button type="button" onClick={() => setResult(false)} className="w-full h-12 mt-2 rounded-2xl bg-white/10 font-bold">Nochmal draufschauen</button>
              <button type="button" disabled={busy} onClick={again} data-testid="z-again" className="w-full h-12 mt-2 rounded-2xl bg-white/10 font-bold">Neue Runde (nicht speichern)</button>
            </div></div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Gäste umbenennen, auch mitten im Spiel */
function Guests({ z, store }: { z: Zettel; store: ZettelStore }) {
  const guests = z.players.filter((p) => p.guest)
  if (!guests.length) return null
  return (
    <div className="glass rounded-2xl p-3 mb-3 flex flex-col gap-2">
      <div className="text-base font-bold">Gäste umbenennen</div>
      {guests.map((g) => (
        <input key={`${g.id}-${g.name}`} defaultValue={g.name} maxLength={14} enterKeyHint="done" aria-label={`Name von ${g.name}`} data-testid="z-guest-name" onFocus={(e) => e.target.select()}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
          onBlur={(e) => { const n = e.target.value.trim(); if (!n) e.target.value = g.name; else if (n !== g.name) store.change(z.id, (x) => rename(x, g.id, n)) }}
          className="h-12 rounded-xl bg-white/10 px-3 text-base font-bold outline-none focus:ring-2 ring-cyan" />
      ))}
    </div>
  )
}

/** Kumpel aus der Freundesliste auf den laufenden Zettel holen */
function Invite({ z, store }: { z: Zettel; store: ZettelStore }) {
  const toast = useToast()
  const [mates, setMates] = useState<Mate[]>([])
  const [who, setWho] = useState<Mate | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { loadMates(8).then(setMates) }, [])
  const free = mates.filter((m) => !z.players.some((p) => p.id === m.id))
  const guests = z.players.filter((p) => p.guest)
  const full = z.players.length >= 8
  const go = async (m: Mate, guest?: string) => {
    setBusy(true)
    const err = await store.invite(z, m.id, guest)
    setBusy(false)
    setWho(null)
    if (err) toast(err, 'error')
    else toast(`${m.name} ist dabei und sieht den Zettel 👥`, 'good')
  }
  const chip = 'min-h-12 px-4 rounded-xl font-bold disabled:opacity-50'
  return (
    <div className="glass rounded-2xl p-3 flex flex-col gap-2" data-testid="z-invite">
      <div className="text-sm font-bold">{who ? `Wie spielt ${who.name} mit?` : 'Kumpel dazuholen'}</div>
      {who ? (
        <div className="flex flex-col gap-2">
          {!full && <button type="button" disabled={busy} onClick={() => go(who)} data-testid="z-invite-new" className={`${chip} bg-cyan/15 border border-cyan/40`}>Als neuer Spieler</button>}
          {guests.map((g) => <button key={g.id} type="button" disabled={busy} onClick={() => go(who, g.id)} data-testid={`z-invite-as-${g.name}`} className={`${chip} bg-white/10`}>Übernimmt „{g.name}“ mit allen Punkten</button>)}
          <button type="button" onClick={() => setWho(null)} className={`${chip} text-muted`}>Abbrechen</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {free.map((m) => (
            <button key={m.id} type="button" disabled={busy || (full && !guests.length)} onClick={() => (guests.length ? setWho(m) : go(m))} data-testid={`z-invite-${m.name}`} className={`${chip} bg-cyan/15 border border-cyan/40 flex items-center gap-2`}>
              {m.online && <OnlineDot on />}+ {m.name}
            </button>
          ))}
          {!free.length && <span className="text-sm text-muted">Keine weiteren Kumpels in deiner Liste. Neue fügst du auf der Startseite unter „Kumpels“ hinzu.</span>}
        </div>
      )}
    </div>
  )
}
