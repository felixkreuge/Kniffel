// 🌊 Seeschlacht: Schiffe versenken mit 3 bis 6 Leuten. Alle laden gleichzeitig und geheim eine Salve, dann schlägt alles auf einmal ein.
// Der Server rechnet die Runde (ships_salvo / ships_resolve, Migration 0039), hier wird sie See für See gezeigt.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Sheet } from '../../../components/ui'
import { fx } from '../../../lib/fx'
import { gearOf } from '../../../lib/cosmetics'
import { area, cells, neighbours, parseShip, salvoSize, type Ship } from '../../../games/ships/rules'
import type { GameProps } from '../types'
import { EXTRAS, KLASSEN, nameOf, preload } from './art'
import { SeaBoard, coord, type Aim, type Shot } from './SeaBoard'

interface Salvo { by: string; to: string; kind: Aim; cells: number[]; hits: number; sunk: number[] }
interface Last { n: number; salvos: Salvo[]; out: string[]; fresh: Record<string, number> }
interface Plan { to: string; kind: Aim; cell: number }
/** Rundgang über die beschossenen Seen. stage 0 = Kamera hin, 1 = Granaten und Bomben, 2 = Torpedos, 3 = fertig */
interface Tour { n: number; list: string[]; i: number; stage: number }

const ICON: Record<Aim, string> = { shot: '🎯', radar: '📡', bomb: '💣', torpedo: '🚀' }
const HOW: Partial<Record<Aim, string>> = { radar: 'Zählt Schiffsteile in 3×3 Feldern, nur für dich' }
const und = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l[l.length - 1]}`)
const planName = (p: Plan) => (p.kind === 'torpedo' ? `Reihe ${Math.floor(p.cell / 10) + 1}` : coord(p.cell))
const seenKey = (id: string) => `see-${id}`
const loadSeen = (id: string) => { try { return Number(sessionStorage.getItem(seenKey(id)) ?? 0) } catch { return 0 } }

/** Kleine Übersicht eines Seegebiets */
const Mini = memo(function Mini({ shots, ships, sunk }: { shots: Shot[]; ships: Ship[]; sunk: Ship[] }) {
  const bar = (s: Ship, col: string, k: string) => <rect key={k} x={s.x * 10 + 1.5} y={s.y * 10 + 1.5} width={(s.dir === 'h' ? s.len : 1) * 10 - 3} height={(s.dir === 'v' ? s.len : 1) * 10 - 3} rx="3.5" fill={col} />
  return (
    <svg viewBox="0 0 100 100" className="w-full aspect-square rounded-lg block" style={{ background: 'linear-gradient(160deg,#0d6296,#06304f)' }}>
      {ships.map((s, i) => bar(s, '#9fb4c8', `s${i}`))}
      {sunk.map((s, i) => bar(s, '#3a1109', `w${i}`))}
      {shots.map(([c, r]) => <circle key={c} cx={(c % 10) * 10 + 5} cy={Math.floor(c / 10) * 10 + 5} r={r === 'miss' ? 1.9 : 3.7} fill={r === 'miss' ? 'rgba(255,255,255,.65)' : '#ff6a1f'} />)}
    </svg>
  )
})

export function Seeschlacht({ m, players, me, priv, act, top, done }: GameProps) {
  const st = m.state
  const last = st.last as Last | undefined
  const round = Number(st.round ?? 1)
  const out = (st.out ?? {}) as Record<string, number>
  const touch = !!m.settings.touch
  const name = useCallback((u: string) => (u === me ? 'dir' : players.find((p) => p.user_id === u)?.profiles?.display_name ?? '?'), [players, me])
  const order = useMemo(() => [...players].sort((a, b) => Number(b.user_id === me) - Number(a.user_id === me) || a.seat - b.seat), [players, me])
  const skinOf = useCallback((u: string) => gearOf(players.find((p) => p.user_id === u)?.profiles?.gear, 'fleet'), [players])
  useEffect(() => { preload(...players.map((p) => skinOf(p.user_id))) }, [players, skinOf])

  // ── Was ist schon gezeigt? Frische Schüsse der letzten Runde bleiben verdeckt, bis ihr Einschlag dran ist ──
  const [played, setPlayed] = useState(() => (m.mode === 'async' ? Math.max(loadSeen(m.id), (last?.n ?? 0) - 1) : last?.n ?? 0))
  const [tour, setTour] = useState<Tour | null>(null)
  const pending = !!last && played < last.n
  const torps = useCallback((u: string) => { // so viele der frischen Felder kommen nur von Torpedos (stehen am Ende)
    if (!last) return 0
    const rest = new Set(last.salvos.filter((s) => s.to === u && s.kind !== 'torpedo').flatMap((s) => s.cells))
    return ((st.fields?.[u] ?? []) as Shot[]).slice(-(last.fresh[u] ?? 0)).filter(([c]) => !rest.has(c)).length
  }, [last, st.fields])
  const disp = useMemo(() => Object.fromEntries(players.map(({ user_id: u }) => {
    const all = (st.fields?.[u] ?? []) as Shot[]
    if (!pending) return [u, all]
    const fresh = last!.fresh[u] ?? 0, at = tour?.n === last!.n ? tour.list.indexOf(u) : -1
    const hide = at < 0 || at > tour!.i || (at === tour!.i && tour!.stage === 0) ? fresh : at === tour!.i && tour!.stage === 1 ? torps(u) : 0
    return [u, hide ? all.slice(0, all.length - hide) : all]
  })) as Record<string, Shot[]>, [players, st.fields, pending, last, tour, torps])
  const sunk = useMemo(() => Object.fromEntries(players.map(({ user_id: u }) => {
    const hit = new Set(disp[u].filter((s) => s[1] === 'sunk').map((s) => s[0]))
    return [u, ((st.sunk?.[u] ?? []) as string[]).map(parseShip).filter((s) => cells(s).some((c) => hit.has(c)))]
  })) as Record<string, Ship[]>, [players, disp, st.sunk])
  const isOut = (u: string) => out[u] !== undefined && (sunk[u].length === 5 || !last?.out.includes(u) || !pending)

  const playing = m.status === 'playing'
  const over = !playing && !pending && !tour
  const fleets = (over ? st.fleets ?? {} : {}) as Record<string, Ship[]>
  const ghost = out[me] !== undefined
  const quit = !!players.find((p) => p.user_id === me)?.forfeited
  const locked = !!st.locked?.[me]
  const size = salvoSize(round, ghost)

  const [focus, setFocus] = useState<string>(() => order.find((p) => p.user_id !== me && out[p.user_id] === undefined)?.user_id ?? me)
  const [plan, setPlan] = useState<Plan[]>([])
  const [tool, setTool] = useState<Aim>('shot')
  const [sending, setSending] = useState(false)
  const [log, setLog] = useState(false)
  const [pop, setPop] = useState<{ id: number; text: string; tone: string } | null>(null)
  const say = useCallback((text: string, tone: string, ms = 1300) => { const id = Date.now(); setPop({ id, text, tone }); setTimeout(() => setPop((p) => (p?.id === id ? null : p)), ms) }, [])
  const target = useRef(focus) // zuletzt beschossener Gegner

  // ── Rundgang ──
  const finish = useCallback((n: number) => { setTour(null); setPlayed(n); try { sessionStorage.setItem(seenKey(m.id), String(n)) } catch { /* egal */ } }, [m.id])
  useEffect(() => {
    if (!last || !pending) return
    const mine = new Set(last.salvos.filter((s) => s.by === me).map((s) => s.to)), rank = (u: string) => (u === me ? 2 : mine.has(u) ? 0 : 1)
    const list = Object.keys(last.fresh).sort((a, b) => rank(a) - rank(b))
    if (list.length) setTour({ n: last.n, list, i: 0, stage: 0 }); else finish(last.n)
  }, [last?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  const step = useCallback((t: Tour): Tour | null => {
    const u = t.list[t.i], tp = torps(u), normal = (last?.fresh[u] ?? 0) - tp
    if (t.stage === 0) return { ...t, stage: normal ? 1 : 2 }
    if (t.stage === 1 && tp) return { ...t, stage: 2 }
    if (t.stage < 3) return { ...t, stage: 3 }
    return t.i + 1 < t.list.length ? { ...t, i: t.i + 1, stage: 0 } : null
  }, [last, torps])
  const go = useCallback((t: Tour) => { const n = step(t); if (n) setTour(n); else finish(t.n) }, [step, finish])
  const tourKey = tour ? `${tour.n}-${tour.i}-${tour.stage}` : ''
  useEffect(() => {
    if (!tour) return
    const u = tour.list[tour.i], rel = u === me || last?.salvos.some((s) => s.by === me && s.to === u)
    if (tour.stage === 0) setFocus(u)
    const fell = tour.stage === 3 && last?.out.includes(u)
    if (fell) { say(u === me ? 'Deine Flotte ist versenkt!' : `${name(u)} ist raus! ☠️`, u === me ? 'text-loss' : 'text-gold', 1500); if (u !== me) fx.score() }
    // Einschläge melden sich über onBusy fertig, die lange Frist ist nur Sicherheitsnetz
    const t = setTimeout(() => go(tour), tour.stage === 0 ? (rel ? 550 : 380) : tour.stage === 3 ? (fell ? 1500 : 120) : 5000)
    return () => clearTimeout(t)
  }, [tourKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const busy = (b: boolean) => { if (!b && tour && (tour.stage === 1 || tour.stage === 2)) go(tour) }
  const skip = () => { if (tour) { fx.tick(); finish(tour.n) } }

  // ── Neue Runde: Plan leeren, wieder auf einen Gegner schauen ──
  const ready = playing && !pending && !tour
  const alive = order.filter((p) => p.user_id !== me && out[p.user_id] === undefined)
  useEffect(() => { setPlan([]); setTool('shot'); setSending(false) }, [round])
  useEffect(() => {
    if (!ready) return
    setFocus(out[target.current] === undefined && target.current !== me ? target.current : alive[0]?.user_id ?? me)
    if (!locked && round > 1) fx.turn()
  }, [ready, round]) // eslint-disable-line react-hooks/exhaustive-deps
  // Ende: erst die Flotte des Siegers zeigen, habe ich gewonnen die des letzten Gegners
  useEffect(() => {
    if (!over) return
    const foes = order.filter((p) => p.user_id !== me).sort((a, b) => Number(!!m.winners?.includes(b.user_id)) - Number(!!m.winners?.includes(a.user_id)) || (out[b.user_id] ?? 999) - (out[a.user_id] ?? 999))
    setFocus(foes[0]?.user_id ?? me)
    if (m.winners?.includes(me)) fx.win()
  }, [over]) // eslint-disable-line react-hooks/exhaustive-deps
  const scans = useMemo(() => ((priv.scans ?? []) as [string, number, number, number][]), [priv.scans])
  const scanN = useRef(scans.length)
  useEffect(() => {
    if (!ready || scans.length <= scanN.current) return
    scanN.current = scans.length
    const [u, , n] = scans[scans.length - 1]
    fx.sonar(); say(`📡 ${n ? `${n} ${n === 1 ? 'Schiffsteil' : 'Schiffsteile'}` : 'Nichts'} bei ${name(u)}`, 'text-win', 2200); setFocus(u); target.current = u
  }, [ready, scans, say, name])

  // ── Salve planen ──
  const can = ready && !locked && !sending && !quit
  const shown: Plan[] = locked ? (priv.salvo as Plan[] | undefined) ?? plan : plan
  const aimable = can && focus !== me && out[focus] === undefined
  const used = (st.used?.[me] ?? {}) as Partial<Record<Aim, boolean>>
  const fire = (c: number) => {
    target.current = focus
    const same = plan.findIndex((p) => p.to === focus && p.kind === 'shot' && p.cell === c)
    if (tool === 'shot' && same >= 0) { fx.tick(); setPlan(plan.filter((_, i) => i !== same)); return }
    if (plan.length >= size) { fx.zero(); say('Salve ist voll', 'text-cyan'); return }
    fx.hold(); setPlan([...plan, { to: focus, kind: tool, cell: c }]); setTool('shot')
  }
  const submit = async () => {
    if (!can || !plan.length) return
    setSending(true); fx.cannon()
    await act('ships_salvo', { p_id: m.id, p_round: round, p_shots: plan })
    setTimeout(() => setSending(false), 2500) // nur falls es schiefging: sonst meldet der neue Stand „geladen“
  }
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!m.deadline || !playing) { setLeft(0); return }
    const f = () => setLeft(Math.max(0, Math.ceil((new Date(m.deadline!).getTime() - Date.now()) / 1000)))
    f(); const t = setInterval(f, 500)
    return () => clearInterval(t)
  }, [m.deadline, playing])
  // Kurz vor Schluss: was schon gewählt ist, geht trotzdem raus
  useEffect(() => { if (left > 0 && left <= 2 && plan.length) submit() }, [left]) // eslint-disable-line react-hooks/exhaustive-deps

  const waiting = players.filter((p) => !p.forfeited && !st.locked?.[p.user_id] && !st.away?.[p.user_id] && p.user_id !== me && (out[p.user_id] === undefined || (m.mode === 'live' && !p.is_bot)))
  const safe = useMemo(() => {
    if (touch || over) return undefined
    const shot = new Set(disp[focus].map((s) => s[0]))
    return new Set(sunk[focus].flatMap((s) => cells(s).flatMap(neighbours)).filter((c) => c >= 0 && c < 100 && !shot.has(c)))
  }, [touch, over, disp, sunk, focus])
  const marks = useMemo(() => { const shot = new Set((disp[focus] ?? []).map((s) => s[0])); return ready ? shown.filter((p) => p.to === focus).map((p) => (p.kind === 'shot' ? [p.cell] : area(p.kind, p.cell)).filter((c) => !shot.has(c))) : [] }, [ready, shown, focus, disp])
  const myShips = (priv.ships as Ship[]) ?? []
  const sel = EXTRAS.find((e) => e.k === tool)
  const from = tour && last ? [...new Set(last.salvos.filter((s) => s.to === tour.list[tour.i]).map((s) => s.by))].map((u) => (u === me ? 'dir' : name(u))) : []
  const winners = (m.winners ?? []).map((u) => (u === me ? 'du' : name(u)))
  const free = size - plan.length

  const [head, sub] = tour ? [focus === me ? 'Einschläge bei dir!' : `Einschläge bei ${name(focus)}`, `von ${und(from)} · Tippen überspringt`]
    : over ? [winners.length === 1 ? (m.winners?.[0] === me ? 'Du gewinnst die Seeschlacht! 🏆' : `${winners[0]} gewinnt! 🏆`) : winners.length ? 'Geteilter Sieg! 🏆' : 'Schlacht vorbei', focus === me ? 'Deine Flotte am Ende' : `So lag die Flotte von ${name(focus)}`]
    : locked || sending ? ['Salve geladen ✓', waiting.length ? `Warte auf ${und(waiting.map((p) => name(p.user_id)))}` : 'Gleich knallt’s …']
    : !playing ? ['Schlacht vorbei', '']
    : focus === me ? [`Runde ${round} · Deine Flotte`, 'Tipp unten auf einen Gegner']
    : isOut(focus) ? [`${name(focus)} ist versenkt`, 'Such dir ein anderes Ziel']
    : sel ? [`${sel.icon} ${sel.name} auf ${name(focus)}`, HOW[sel.k] ?? sel.how]
    : [`${ghost ? '👻' : `Runde ${round} ·`} Ziel auf ${name(focus)}`, free ? `${ghost ? 'Dein Geisterschiff hat einen Schuss' : `Noch ${free} ${free === 1 ? 'Schuss' : 'Schüsse'} wählen`}` : 'Salve voll, Feuer frei!']

  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col" data-testid="sea" data-round={round} data-state={tour ? 'tour' : over ? 'over' : can ? 'plan' : 'wait'} onClick={tour ? skip : undefined}>
      {top}
      <div className="px-3 pb-safe flex flex-col gap-2">
        <div className={`h-14 rounded-2xl pl-3 pr-1 flex items-center gap-2 ${can ? 'bg-hertha text-white' : over ? 'bg-gold/20' : 'bg-white/8'}`} data-testid="ships-status">
          <div className="flex-1 min-w-0 leading-tight"><div className="font-black truncate">{head}</div><div className={`text-xs truncate ${can ? 'text-white/85' : 'text-muted'}`}>{sub}</div></div>
          {ready && left > 0 && <span className={`font-mono font-black text-lg ${left <= 10 ? 'text-gold' : 'opacity-80'}`}>{left}</span>}
          {last && !tour && <button type="button" onClick={() => setLog(true)} aria-label="Letzte Runde" data-testid="sea-log" className="w-12 h-12 text-xl">📜</button>}
        </div>

        <div className="relative mx-auto" style={{ width: 'min(100%, max(250px, calc(100dvh - 408px)))' }}>
          <SeaBoard key={`${focus}-${over}`} testid={focus === me ? 'own' : 'enemy'} big skin={skinOf(focus)} ships={focus === me ? myShips : fleets[focus] ?? []} reveal={over && focus !== me} sunk={((st.sunk?.[focus] ?? []) as string[]).map(parseShip)} shots={disp[focus]}
            safe={aimable ? safe : undefined} scans={focus === me || tour ? undefined : scans.filter((s) => s[0] === focus).map((s) => [s[1], s[2]] as [number, number])} lastKind={tour?.stage === 2 ? 'torpedo' : 'bomb'} fromTop={focus === me} plans={marks}
            aim={aimable ? tool : null} onFire={fire} onBusy={busy}
            onImpact={({ res, ship, n }) => { const own = focus === me; if (ship) say(own ? `${nameOf(ship)} verloren` : `${nameOf(ship)} versenkt!`, own ? 'text-loss' : 'text-gold'); else if (res !== 'miss') say(n > 1 ? `${n} Treffer!` : 'Treffer!', own ? 'text-loss' : 'text-gold'); else if (!n) say('Wasser', 'text-cyan') }} />
          <div className="absolute inset-0 z-20 pointer-events-none grid place-items-center overflow-hidden">
            <AnimatePresence>
              {pop && <motion.div key={pop.id} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ y: -30, opacity: 0 }} transition={{ type: 'spring', damping: 14, stiffness: 260 }}
                className={`[grid-area:1/1] px-4 text-center text-4xl font-black italic ${pop.tone}`} style={{ textShadow: '0 2px 0 #000a, 0 0 18px #000c' }} data-testid="ships-pop">{pop.text}</motion.div>}
            </AnimatePresence>
          </div>
        </div>

        {/* Alle Flotten: antippen = ansehen bzw. zielen */}
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${order.length}, minmax(0, ${order.length < 5 ? '84px' : '1fr'}))`, justifyContent: 'center' }} data-testid="sea-tabs">
          {order.map((p) => {
            const u = p.user_id, dead = isOut(u), n = ready ? shown.filter((x) => x.to === u).length : 0, win = over && m.winners?.includes(u)
            return (
              <button key={u} type="button" disabled={!!tour} onClick={() => { fx.tick(); setFocus(u); if (u !== me) target.current = u }} data-testid={`sea-tab-${p.seat}`} data-me={u === me ? '1' : undefined} data-out={dead ? '1' : undefined} aria-pressed={focus === u}
                className={`relative rounded-xl p-1 border-2 ${focus === u ? 'border-gold bg-gold/15' : 'border-transparent bg-white/5'}`}>
                <span className={`block ${dead && !over ? 'opacity-40' : ''}`}><Mini shots={disp[u]} ships={u === me ? myShips : fleets[u] ?? []} sunk={sunk[u]} /></span>
                <span className="block text-xs font-bold truncate mt-0.5">{u === me ? 'Du' : name(u)}</span>
                <span className="flex justify-center gap-[2px] h-1.5 mt-0.5">{KLASSEN.map((k, i) => { const gone = sunk[u].filter((s) => s.len === k.len).length > KLASSEN.slice(0, i).filter((g) => g.len === k.len).length; return <i key={i} className={`h-1 rounded-full ${gone || p.forfeited ? 'bg-white/15' : 'bg-win'}`} style={{ width: k.len * 2 }} /> })}</span>
                {(win || dead) && <span className="absolute inset-x-0 top-[18%] text-2xl text-center">{win ? '👑' : p.forfeited ? '🏳️' : over ? '' : u === me ? '👻' : '☠️'}</span>}
                {n > 0 && <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-gold text-night text-xs font-black grid place-items-center">{n}</span>}
                {playing && ready && st.locked?.[u] && <span className="absolute -top-1 -left-1 w-5 h-5 rounded-full bg-win text-night text-xs font-black grid place-items-center">✓</span>}
              </button>
            )
          })}
        </div>

        {over ? (
          <motion.button whileTap={{ scale: 0.97 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={done} data-testid="ships-done" className="h-14 rounded-2xl btn-gold font-black text-lg">Weiter zum Ergebnis ➜</motion.button>
        ) : (
          <>
            {/* Salve: antippen = Schuss zurücknehmen */}
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }} data-testid="sea-salvo">
              {Array.from({ length: size }, (_, i) => {
                const p = tour || !ready ? undefined : shown[i]
                return (
                  <button key={i} type="button" disabled={!p || !can} onClick={() => { fx.tick(); setPlan(plan.filter((_, k) => k !== i)) }} data-testid={`sea-slot-${i}`} data-full={p ? '1' : undefined}
                    className={`h-12 rounded-xl px-1 text-center leading-tight border-2 ${p ? 'border-gold/70 bg-gold/15' : 'border-dashed border-white/15'}`}>
                    {p ? <><span className="block font-black text-sm truncate">{ICON[p.kind]} {planName(p)}</span><span className="block text-xs text-muted truncate">{name(p.to)}</span></> : <span className="text-white/25 text-lg">🎯</span>}
                  </button>
                )
              })}
            </div>
            {!!m.settings.specials && (
              <div className="grid grid-cols-3 gap-2">
                {EXTRAS.map((e) => {
                  const gone = !!used[e.k] || shown.some((p) => p.kind === e.k), on = tool === e.k
                  return (
                    <button key={e.k} type="button" disabled={gone || !can || ghost || (!on && !free)} onClick={() => { setTool(on ? 'shot' : e.k); fx.hold() }} data-testid={`extra-${e.k}`} data-used={gone ? '1' : '0'}
                      className={`h-12 rounded-2xl border-2 font-black text-sm flex items-center justify-center gap-1.5 ${on ? 'border-gold bg-gold text-night' : gone || ghost ? 'border-transparent bg-white/5 opacity-35' : 'border-white/15 bg-white/8'} ${used[e.k] ? 'line-through' : ''}`}>
                      <span className="text-lg">{e.icon}</span>{e.name}
                    </button>
                  )
                })}
              </div>
            )}
            <motion.button whileTap={{ scale: 0.97 }} disabled={!can || free > 0} onClick={submit} data-testid="sea-fire" className="h-14 rounded-2xl btn-gold font-black text-lg disabled:opacity-40">
              {locked || sending ? 'Geladen ✓' : tour || !ready ? 'Runde läuft …' : free > 0 ? `${plan.length} von ${size} geladen` : 'FEUER! 💥'}
            </motion.button>
          </>
        )}
      </div>

      <Sheet open={log} onClose={() => setLog(false)} title={`📜 Runde ${last?.n ?? ''}`}>
        <div className="flex flex-col gap-2 pb-2" data-testid="sea-log-list">
          {last?.salvos.map((s, i) => (
            <div key={i} className="rounded-2xl bg-white/5 px-3 py-2 flex items-center gap-2">
              <span className="text-xl">{ICON[s.kind]}</span>
              <span className="flex-1 min-w-0 text-sm"><b>{s.by === me ? 'Du' : name(s.by)}</b> auf <b>{s.to === me ? 'dich' : name(s.to)}</b><span className="text-muted"> · {s.kind === 'torpedo' ? `Reihe ${Math.floor(s.cells[0] / 10) + 1}` : s.kind === 'bomb' ? 'Bombe' : coord(s.cells[0])}</span></span>
              <span className={`text-sm font-black text-right ${s.sunk.length ? 'text-gold' : s.hits ? 'text-win' : 'text-muted'}`}>{s.sunk.length ? `${s.sunk.map((l) => KLASSEN.find((k) => k.len === l)!.name).join(', ')} versenkt` : s.hits ? (s.hits > 1 ? `${s.hits} Treffer` : 'Treffer') : 'Wasser'}</span>
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  )
}
