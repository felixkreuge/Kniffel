import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { fx } from '../../lib/fx'
import type { GameProps } from './types'
import { useGear } from '../../lib/gear'
import { gearOf } from '../../lib/cosmetics'
import { cells, fits, neighbours, parseShip as parse, randomFleet, type Ship, type Special } from '../../games/ships/rules'
import type { Ctx } from '../../games/engine'
import { EXTRAS, KLASSEN, SEA, art, nameOf, preload } from './ships/art'
import { Seeschlacht } from './ships/Seeschlacht'
import { SeaBoard, ShipImg, type Aim, type BoardHandle, type Shot } from './ships/SeaBoard'

const mix = (touch: boolean) => randomFleet({ rand: Math.random } as Ctx, touch)

/** Nächster freier Platz in der Nähe */
function nearest(s: Ship, others: Ship[], touch: boolean, max: number): Ship | null {
  let best: Ship | null = null, d = max
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
    const n = { ...s, x, y }, dist = Math.hypot(x - s.x, y - s.y)
    if (dist < d && fits(n, others, touch)) { best = n; d = dist }
  }
  return best
}

// ── Flotte aufstellen: ziehen = verschieben, antippen = drehen ──
function Harbor({ fleet, setFleet, skin, touch }: { fleet: Ship[]; setFleet: (f: Ship[]) => void; skin: string; touch: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ i: number; ox: number; oy: number; x: number; y: number; moved: boolean } | null>(null)
  const [no, setNo] = useState<number | null>(null)
  const pos = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 10, ((e.clientY - r.top) / r.height) * 10] }
  const others = (i: number) => fleet.filter((_, k) => k !== i)
  const shake = (i: number) => { setNo(i); fx.zero(); setTimeout(() => setNo(null), 400) }

  const down = (e: React.PointerEvent) => {
    const [px, py] = pos(e)
    // großzügig greifen: das nächste Schiff im Umkreis von knapp einem Feld
    let i = -1, d = 0.9
    fleet.forEach((s, k) => cells(s).forEach((c) => { const q = Math.max(Math.abs((c % 10) + 0.5 - px), Math.abs(Math.floor(c / 10) + 0.5 - py)); if (q < d) { d = q; i = k } }))
    if (i < 0) return
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* egal */ }
    fx.hold()
    setDrag({ i, ox: px - fleet[i].x, oy: py - fleet[i].y, x: fleet[i].x, y: fleet[i].y, moved: false })
  }
  const move = (e: React.PointerEvent) => {
    if (!drag) return
    const [px, py] = pos(e), x = px - drag.ox, y = py - drag.oy, s = fleet[drag.i]
    setDrag({ ...drag, x, y, moved: drag.moved || Math.hypot(x - s.x, y - s.y) > 0.3 })
  }
  const snap = drag && { ...fleet[drag.i], x: Math.round(drag.x), y: Math.round(drag.y) }
  const ok = !!snap && fits(snap, others(drag!.i), touch)
  const up = () => {
    if (!drag || !snap) return
    const { i } = drag, s = fleet[i]
    setDrag(null)
    let n: Ship | null
    if (drag.moved) n = ok ? snap : nearest(snap, others(i), touch, 2.3)
    else {
      const dir = s.dir === 'h' ? 'v' as const : 'h' as const, m = Math.floor((s.len - 1) / 2)
      n = nearest({ ...s, dir, x: s.x + (s.dir === 'h' ? m : -m), y: s.y + (s.dir === 'h' ? -m : m) }, others(i), touch, 14)
    }
    if (!n) { shake(i); return }
    fx.score(); setFleet(fleet.map((o, k) => (k === i ? n! : o)))
  }
  return (
    <div ref={box} className="relative w-full aspect-square rounded-2xl overflow-hidden border border-cyan/30 bg-[#062a4a] select-none" style={{ touchAction: 'none' }} data-testid="place"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
      <div className="sea sea-move" style={{ backgroundImage: `url(${SEA})` }} />
      <div className="absolute inset-0 sea-grid" />
      {drag?.moved && snap && cells(snap).filter((_, k) => { const x = snap.x + (snap.dir === 'h' ? k : 0), y = snap.y + (snap.dir === 'v' ? k : 0); return x >= 0 && x < 10 && y >= 0 && y < 10 }).map((c) => (
        <span key={c} className={`absolute sea-cell border-2 ${ok ? 'bg-win/35 border-win' : 'bg-loss/40 border-loss'}`} style={{ left: `${(((c % 10) + 10) % 10) * 10}%`, top: `${Math.floor(c / 10) * 10}%` }} />
      ))}
      {fleet.map((s, i) => {
        // gezogenes Schiff liegt oben (z-10)
        const on = drag?.i === i && drag.moved
        return <ShipImg key={i} s={on ? { ...s, x: drag!.x, y: drag!.y } : s} skin={skin} className={`${on ? 'z-10 drop-shadow-2xl' : 'transition-[left,top] duration-200'} ${no === i ? 'ship-no' : ''}`} />
      })}
    </div>
  )
}

/** Zu zweit das klassische Duell, ab drei Leuten die Seeschlacht. Aufstellen ist bei beiden gleich */
export function Ships(p: GameProps) {
  return p.m.settings.multi && p.m.state.phase !== 'place' ? <Seeschlacht {...p} /> : <Duell {...p} />
}

function Duell({ m, players, me, priv, act, top, local, done }: GameProps) {
  const skin = useGear('fleet')
  const touch = !!m.settings.touch
  const phase = m.state.phase as 'place' | 'battle' | 'over'
  const opp = players.find((p) => p.user_id !== me)!
  const oppSkin = gearOf(opp.profiles?.gear, 'fleet')
  const oppName = opp.profiles?.display_name ?? 'Gegner'
  const ready = !!m.state.ready?.[me]
  const myShips = useMemo(() => (priv.ships as Ship[]) ?? [], [priv.ships])
  const [fleet, setFleet] = useState<Ship[]>(() => mix(touch))
  const [sending, setSending] = useState(false)
  useEffect(() => { preload(skin, oppSkin) }, [skin, oppSkin])

  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!m.deadline) { setLeft(0); return }
    const f = () => setLeft(Math.max(0, Math.ceil((new Date(m.deadline!).getTime() - Date.now()) / 1000)))
    f(); const t = setInterval(f, 500)
    return () => clearInterval(t)
  }, [m.deadline])

  // ── Schlacht ──
  const st = m.state
  const myShots = useMemo<Shot[]>(() => st.shots?.[me] ?? [], [st.shots, me])
  const oppShots = useMemo<Shot[]>(() => st.shots?.[opp.user_id] ?? [], [st.shots, opp.user_id])
  const sunkOpp = useMemo(() => ((st.sunk?.[opp.user_id] ?? []) as string[]).map(parse), [st.sunk, opp.user_id])
  const sunkMine = useMemo(() => ((st.sunk?.[me] ?? []) as string[]).map(parse), [st.sunk, me])
  const last = st.last as { n: number; by: string; kind: Aim; cells: number[]; found?: number } | undefined
  const myTurn = m.turn === me && m.status === 'playing'
  const used = (st.used?.[me] ?? {}) as Partial<Record<Special, boolean>>
  // Neben versenkten Schiffen kann nichts liegen: markieren und sperren
  const safe = useMemo(() => {
    const shot = new Set(myShots.map((s) => s[0]))
    return touch ? undefined : new Set(sunkOpp.flatMap((s) => cells(s).flatMap(neighbours)).filter((c) => c >= 0 && c < 100 && !shot.has(c)))
  }, [touch, sunkOpp, myShots])
  const oppFleet = ((st.fleets ?? {}) as Record<string, Ship[]>)[opp.user_id] ?? []

  // Letzten Zug des Gegners beim Öffnen nochmal zeigen
  const [replay] = useState(() => (phase === 'battle' && myTurn && last && last.by !== me && last.kind !== 'radar' ? last.cells.length : 0))
  const [view, setView] = useState<'enemy' | 'own'>(replay ? 'own' : 'enemy')
  const [busyOwn, setBusyOwn] = useState(false)
  const [busyEnemy, setBusyEnemy] = useState(false)
  const [tool, setTool] = useState<Aim>('shot')
  const [pop, setPop] = useState<{ id: number; text: string; tone: string } | null>(null)
  const enemy = useRef<BoardHandle>(null)

  // Gegner dran → eigene Flotte groß, ich dran → gegnerisches Gewässer groß. Erst, wenn alles eingeschlagen ist
  const live = m.mode === 'live' || !!m.vs_bot
  useEffect(() => {
    if (busyOwn || busyEnemy || sending) return
    const want = myTurn || local || !live || m.status !== 'playing' ? 'enemy' : 'own'
    const t = setTimeout(() => setView(want), 350)
    return () => clearTimeout(t)
  }, [myTurn, busyOwn, busyEnemy, sending, live, local, m.status])
  useEffect(() => { if (busyOwn) setView('own') }, [busyOwn])

  const say = useCallback((text: string, tone: string) => { const id = Date.now(); setPop({ id, text, tone }); setTimeout(() => setPop((p) => (p?.id === id ? null : p)), 1300) }, [])
  const impact = (mine: boolean) => ({ res, ship, n }: { res: string; ship?: Ship; n: number }) => {
    if (res === 'miss') say('Wasser', 'text-cyan')
    else if (ship) say(mine ? `${nameOf(ship)} versenkt!` : `${nameOf(ship)} verloren`, mine ? 'text-gold' : 'text-loss')
    else say(n > 1 ? `${n} Treffer!` : 'Treffer!', mine ? 'text-gold' : 'text-loss')
  }
  const seen = useRef(last?.n ?? 0)
  useEffect(() => {
    if (!last || last.n === seen.current) return
    seen.current = last.n
    if (last.kind === 'radar') {
      if (last.by !== me) { fx.sonar(); say(`📡 ${oppName} klärt auf`, 'text-win') } else say(last.found ? `📡 ${last.found} ${last.found === 1 ? 'Schiffsteil' : 'Schiffsteile'}` : '📡 Nichts da', 'text-win')
    }
  }, [last, me, oppName, say])

  const can = myTurn && view === 'enemy' && !sending && !busyEnemy && !busyOwn
  const fire = async (c: number) => {
    if (!can) return
    setSending(true)
    const k = tool
    enemy.current?.launch(k, c); setTool('shot')
    await act(k === 'shot' ? 'ships_shoot' : 'ships_special', k === 'shot' ? { p_id: m.id, p_cell: c } : { p_id: m.id, p_kind: k, p_cell: c })
    // Ergebnis kommt mit dem neuen Spielstand, das Feld zeigt den Einschlag
    setTimeout(() => setSending(false), 250)
  }

  if (phase === 'place') {
    return (
      <div className="min-h-dvh max-w-md mx-auto flex flex-col">
        {top}
        <div className="px-3 flex flex-col gap-3 pb-safe">
          <div className="text-center mt-1">
            <div className="font-black text-xl">{ready ? 'Flotte steht ✓' : 'Stell deine Flotte auf'}</div>
            <div className="text-sm text-muted">{ready ? `Warte, bis ${players.filter((p) => !p.forfeited && !m.state.ready?.[p.user_id]).map((p) => p.profiles?.display_name).join(', ') || oppName} so weit ${m.settings.multi ? 'sind' : 'ist'} …` : 'Ziehen = verschieben · Antippen = drehen'}{left ? ` · ${left}s` : ''}</div>
          </div>
          {ready ? <SeaBoard big skin={skin} ships={myShips} sunk={[]} shots={[]} lastKind="shot" /> : <Harbor fleet={fleet} setFleet={setFleet} skin={skin} touch={touch} />}
          {!ready && (
            <>
              <button type="button" onClick={() => { setFleet(mix(touch)); fx.roll() }} data-testid="ships-random" className="h-12 rounded-2xl glass font-black">🎲 Neu mischen</button>
              <motion.button whileTap={{ scale: 0.97 }} disabled={sending} onClick={async () => { setSending(true); await act('ships_place', { p_id: m.id, p_ships: fleet }); setSending(false) }} data-testid="ships-ready"
                className="h-14 rounded-2xl btn-gold font-black text-lg disabled:opacity-40">Leinen los! ⚓</motion.button>
            </>
          )}
        </div>
      </div>
    )
  }

  // Schlacht vorbei: erst in Ruhe die gegnerische Flotte zeigen, dann weiter zum Ergebnis
  const over = m.status !== 'playing' && phase === 'over'
  const reveal = over && !busyOwn && !busyEnemy
  const hiddenLeft = reveal ? oppFleet.length - sunkOpp.length : 0
  const area = (big: boolean) => ({ gridArea: big ? 'big' : 'small' })
  const big = view === 'enemy'
  const sel = EXTRAS.find((e) => e.k === tool)
  const lost = [...sunkOpp].map((s) => s.len)
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      {top}
      <div className="px-3 pb-safe grid gap-2" style={{ gridTemplateAreas: '"status status" "big big" "extras extras" "small info"', gridTemplateColumns: '44% 1fr' }} data-testid="table" data-turn={can ? '1' : '0'}>
        <div style={{ gridArea: 'status' }} className={`h-12 rounded-2xl px-3 flex items-center justify-center gap-2 text-center font-black leading-tight ${myTurn ? 'bg-hertha text-white' : 'bg-white/5 text-muted'}`} data-testid="ships-status">
          <span className={sel ? 'text-sm' : ''}>{over && reveal ? (view === 'enemy' ? `So lag die Flotte von ${oppName}` : 'Deine Flotte am Ende') : m.status !== 'playing' ? 'Schlacht vorbei' : busyOwn ? `${oppName} feuert!` : !myTurn ? `${oppName} zielt …` : sel ? sel.how : `Feuer frei!${m.settings.salvo ? ` Noch ${st.left} ${st.left === 1 ? 'Schuss' : 'Schüsse'}` : ''}`}</span>
          {m.status === 'playing' && left > 0 && <span className={`font-mono text-sm ${left <= 10 ? 'text-loss' : 'opacity-70'}`}>{left}s</span>}
        </div>

        <div style={area(big)} className="relative">
          <SeaBoard handle={enemy} testid="enemy" big={big} skin={oppSkin} ships={reveal ? oppFleet : []} reveal={reveal} sunk={sunkOpp} shots={myShots} safe={safe} scans={st.scans?.[me]} lastKind={last?.by === me ? last.kind : 'shot'}
            aim={can ? tool : null} onFire={fire} onImpact={impact(true)} onBusy={setBusyEnemy} onTap={() => setView('enemy')} />
        </div>
        <div style={area(!big)} className="relative">
          <SeaBoard testid="own" big={!big} skin={skin} ships={myShips} sunk={sunkMine} shots={oppShots} scans={st.scans?.[opp.user_id]} lastKind={last && last.by !== me ? last.kind : 'shot'} replay={replay} fromTop
            onImpact={impact(false)} onBusy={setBusyOwn} onTap={() => setView('own')} />
        </div>
        <div style={{ gridArea: 'big' }} className="relative z-20 pointer-events-none grid place-items-center overflow-hidden">
          <AnimatePresence>
            {pop && <motion.div key={pop.id} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ y: -30, opacity: 0 }} transition={{ type: 'spring', damping: 14, stiffness: 260 }}
              className={`px-4 text-center text-4xl font-black italic ${pop.tone}`} style={{ textShadow: '0 2px 0 #000a, 0 0 18px #000c' }} data-testid="ships-pop">{pop.text}</motion.div>}
          </AnimatePresence>
        </div>

        <div style={{ gridArea: 'extras' }}>
          {over && done ? (
            <motion.button whileTap={{ scale: 0.97 }} initial={{ opacity: 0 }} animate={{ opacity: reveal ? 1 : 0 }} disabled={!reveal} onClick={done} data-testid="ships-done" className="w-full h-14 rounded-2xl btn-gold font-black text-lg">Weiter zum Ergebnis ➜</motion.button>
          ) : !!m.settings.specials && (
            <div className="grid grid-cols-3 gap-2">
              {EXTRAS.map((e) => (
                <button key={e.k} type="button" disabled={!!used[e.k] || !can} onClick={() => { setTool(tool === e.k ? 'shot' : e.k); fx.hold() }} data-testid={`extra-${e.k}`} data-used={used[e.k] ? '1' : '0'}
                  className={`h-12 rounded-2xl border-2 font-black text-sm flex items-center justify-center gap-1.5 ${tool === e.k ? 'border-gold bg-gold text-night' : used[e.k] ? 'border-transparent bg-white/5 opacity-35 line-through' : 'border-white/15 bg-white/8'} ${!can && !used[e.k] ? 'opacity-60' : ''}`}>
                  <span className="text-lg">{e.icon}</span>{e.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ gridArea: 'info' }} className="min-w-0">
          <div className="text-xs font-bold text-muted truncate">Flotte von {oppName}</div>
          {KLASSEN.map((f, i) => {
            const gone = lost.filter((l) => l === f.len).length > KLASSEN.slice(0, i).filter((g) => g.len === f.len).length
            return (
              <div key={i} className={`flex items-center h-[22px] ${gone ? 'opacity-45' : ''}`}>
                <span className="w-[92px] shrink-0"><img src={art(oppSkin, f.k, 'h')} alt="" className={gone ? 'ship-wreck' : ''} style={{ width: f.len * 18, height: 18 }} /></span>
                <span className={`text-xs font-bold truncate ${gone ? 'line-through' : ''}`}>{f.name}</span>
              </div>
            )
          })}
          {hiddenLeft > 0 && <div className="text-xs font-bold text-gold mt-1" data-testid="ships-hidden">{hiddenLeft === 1 ? '1 Schiff' : `${hiddenLeft} Schiffe`} nicht erwischt</div>}
          <div className="text-xs text-muted mt-1">Treffer {myShots.filter((s) => s[1] !== 'miss').length} von {myShots.length}</div>
        </div>
        <button type="button" style={{ gridArea: 'small' }} onClick={() => setView(big ? 'own' : 'enemy')} aria-label={big ? 'Eigene Flotte groß zeigen' : 'Gegner groß zeigen'} className="z-10 flex items-end p-1" data-testid="ships-swap">
          <span className="text-[11px] font-black rounded-md bg-night/80 px-1.5 py-0.5">{big ? 'Deine Flotte' : oppName}</span>
        </button>
      </div>
    </div>
  )
}
