import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useToast } from '../../components/ui'
import { fx } from '../../lib/fx'
import type { GameProps } from './types'
import { useGear } from '../../lib/gear'
import { FLEETS } from '../../lib/cosmetics'

interface Ship { len: number; x: number; y: number; dir: 'h' | 'v' }
const FLEET = [
  { len: 5, name: 'Schlachtschiff' }, { len: 4, name: 'Kreuzer' }, { len: 3, name: 'Zerstörer' }, { len: 3, name: 'Zerstörer' }, { len: 2, name: 'U-Boot' },
]
const cellsOf = (s: Ship) => Array.from({ length: s.len }, (_, i) => (s.y + (s.dir === 'v' ? i : 0)) * 10 + s.x + (s.dir === 'h' ? i : 0))
const neighbors = (c: number) => {
  const x = c % 10, y = Math.floor(c / 10), out: number[] = []
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const nx = x + dx, ny = y + dy
    if (nx >= 0 && nx < 10 && ny >= 0 && ny < 10) out.push(ny * 10 + nx)
  }
  return out
}
function fits(s: Ship, others: Ship[], touch: boolean) {
  if (s.x < 0 || s.y < 0 || (s.dir === 'h' ? s.x + s.len : s.x + 1) > 10 || (s.dir === 'v' ? s.y + s.len : s.y + 1) > 10) return false
  const taken = new Set(others.flatMap(cellsOf))
  const block = touch ? taken : new Set([...taken].flatMap(neighbors))
  return cellsOf(s).every((c) => !block.has(c) && !taken.has(c))
}
function randomFleet(touch: boolean): (Ship | null)[] {
  for (let t = 0; t < 200; t++) {
    const out: Ship[] = []
    let ok = true
    for (const f of FLEET) {
      let placed = false
      for (let k = 0; k < 200 && !placed; k++) {
        const s: Ship = { len: f.len, dir: Math.random() < 0.5 ? 'h' : 'v', x: Math.floor(Math.random() * 10), y: Math.floor(Math.random() * 10) }
        if (fits(s, out, touch)) { out.push(s); placed = true }
      }
      if (!placed) { ok = false; break }
    }
    if (ok) return out
  }
  return FLEET.map(() => null)
}

function Board({ size, children, onCell, testid, mark }: { size: number; children: (c: number) => React.ReactNode; onCell?: (c: number) => void; testid?: string; mark?: (c: number) => string | undefined }) {
  return (
    <div className="grid gap-[2px] p-1.5 rounded-2xl bg-[#00224a] border border-cyan/20" style={{ gridTemplateColumns: `repeat(10, ${size}px)` }} data-testid={testid}>
      {Array.from({ length: 100 }, (_, c) => (
        <button key={c} type="button" onClick={() => onCell?.(c)} disabled={!onCell} data-testid={testid ? `${testid}-${c}` : undefined} data-shot={mark?.(c)}
          className="relative rounded-[4px] bg-[#0a3a6e]/80 grid place-items-center overflow-hidden" style={{ width: size, height: size }}>
          {children(c)}
        </button>
      ))}
    </div>
  )
}

export function Ships({ m, players, me, priv, act, top }: GameProps) {
  const toast = useToast()
  const hull = FLEETS[useGear('fleet')]
  const touch = !!m.settings.touch
  const phase = m.state.phase as 'place' | 'battle' | 'over'
  const opp = players.find((p) => p.user_id !== me)!
  const oppName = opp.profiles?.display_name ?? 'Gegner'
  const ready = !!m.state.ready?.[me]
  const myShips: Ship[] = (priv.ships as Ship[]) ?? []

  // ── Platzieren ──
  const [fleet, setFleet] = useState<(Ship | null)[]>(FLEET.map(() => null))
  const [sel, setSel] = useState(0)
  const [dir, setDir] = useState<'h' | 'v'>('h')
  const [busy, setBusy] = useState(false)
  const placed = fleet.filter(Boolean) as Ship[]

  const tapPlace = (c: number) => {
    const at = fleet.findIndex((s) => s && cellsOf(s).includes(c))
    if (at >= 0) { setSel(at); setDir(fleet[at]!.dir); const f = [...fleet]; f[at] = null; setFleet(f); fx.hold(); return }
    if (sel < 0 || fleet[sel]) return
    const s: Ship = { len: FLEET[sel].len, x: c % 10, y: Math.floor(c / 10), dir }
    const others = fleet.filter((x, i) => x && i !== sel) as Ship[]
    if (!fits(s, others, touch)) { toast(touch ? 'Passt da nicht hin' : 'Passt nicht – Schiffe dürfen sich nicht berühren', 'error'); return }
    const f = [...fleet]; f[sel] = s; setFleet(f); fx.score()
    setSel(f.findIndex((x) => !x))
  }
  const ready_ = async () => {
    setBusy(true)
    await act('ships_place', { p_id: m.id, p_ships: placed })
    setBusy(false)
  }

  // ── Schlacht ──
  const myShots: [number, string][] = m.state.shots?.[me] ?? []
  const oppShots: [number, string][] = m.state.shots?.[opp.user_id] ?? []
  const sunkOpp: string[] = m.state.sunk?.[opp.user_id] ?? []
  const sunkMine: string[] = m.state.sunk?.[me] ?? []
  const shotMap = useMemo(() => new Map(myShots.map(([c, r]) => [c, r])), [myShots])
  const oppShotMap = useMemo(() => new Map(oppShots.map(([c, r]) => [c, r])), [oppShots])
  const sunkCells = useMemo(() => new Set(sunkOpp.flatMap((s) => { const [len, x, y, d] = s.split(':'); return cellsOf({ len: +len, x: +x, y: +y, dir: d as 'h' | 'v' }) })), [sunkOpp])
  const myCells = useMemo(() => new Set(myShips.flatMap(cellsOf)), [myShips])
  const myTurn = m.turn === me && m.status === 'playing'
  const [last, setLast] = useState<{ c: number; r: string } | null>(null)
  const [left, setLeft] = useState(0)

  useEffect(() => {
    if (!m.deadline) return
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((new Date(m.deadline!).getTime() - Date.now()) / 1000))), 500)
    return () => clearInterval(t)
  }, [m.deadline])

  // Gegnerschuss auf mich animieren
  const lastOpp = oppShots[oppShots.length - 1]
  useEffect(() => { if (lastOpp) { if (lastOpp[1] === 'miss') fx.hold(); else fx.zero() } }, [oppShots.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const shoot = async (c: number) => {
    if (!myTurn || busy || shotMap.has(c)) return
    setBusy(true)
    const r = await act<{ result: string; sunk?: string; won?: boolean }>('ships_shoot', { p_id: m.id, p_cell: c })
    setBusy(false)
    if (!r) return
    setLast({ c, r: r.result })
    if (r.result === 'sunk') { fx.kniffel(); toast('🔥 Versenkt!', 'good') } else if (r.result === 'hit') fx.score(); else fx.roll()
  }

  if (phase === 'place') {
    return (
      <div className="min-h-dvh max-w-md mx-auto flex flex-col">
        {top}
        <div className="px-3 flex flex-col items-center gap-3 pb-safe">
          {ready ? (
            <>
              <div className="font-black text-lg mt-2">Flotte steht ✓</div>
              <Board size={30}>{(c) => (myCells.has(c) ? <span className="absolute inset-0.5 rounded-[3px]" style={{ background: hull.hull }} /> : null)}</Board>
              <div className="text-muted text-sm">Warte, bis {oppName} seine Schiffe platziert hat …{left ? ` (${left}s)` : ''}</div>
            </>
          ) : (
            <>
              <div className="text-sm text-muted text-center mt-1">Schiff wählen, dann aufs Feld tippen. Gesetztes Schiff antippen = wieder aufnehmen.{left ? ` · ${left}s` : ''}</div>
              <Board size={30} onCell={tapPlace} testid="place">
                {(c) => {
                  const idx = fleet.findIndex((s) => s && cellsOf(s).includes(c))
                  return idx >= 0 ? <motion.span layoutId={`ship-${idx}-${c}`} className={`absolute inset-0.5 rounded-[3px] ${idx === sel ? 'bg-gold' : ''}`} style={idx === sel ? undefined : { background: hull.hull }} /> : null
                }}
              </Board>
              <div className="flex gap-1.5 flex-wrap justify-center">
                {FLEET.map((f, i) => (
                  <button key={i} type="button" onClick={() => { setSel(i); if (fleet[i]) { setDir(fleet[i]!.dir); const nf = [...fleet]; nf[i] = null; setFleet(nf) } }}
                    className={`rounded-xl px-2 py-1.5 text-left border-2 ${sel === i ? 'border-gold bg-gold/10' : fleet[i] ? 'border-win/40 bg-win/10' : 'border-white/15 bg-white/5'}`}>
                    <div className="flex gap-0.5">{Array.from({ length: f.len }, (_, k) => <span key={k} className="w-2.5 h-2.5 rounded-sm bg-[#c0c8d4]" />)}</div>
                    <div className="text-[10px] font-bold mt-0.5">{f.name}{fleet[i] ? ' ✓' : ''}</div>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 w-full">
                <button type="button" onClick={() => setDir(dir === 'h' ? 'v' : 'h')} className="h-12 rounded-2xl glass font-black">{dir === 'h' ? '↔︎ Waagerecht' : '↕︎ Senkrecht'}</button>
                <button type="button" onClick={() => { setFleet(randomFleet(touch)); setSel(-1); fx.roll() }} data-testid="ships-random" className="h-12 rounded-2xl glass font-black">🎲 Zufällig</button>
                <button type="button" onClick={() => { setFleet(FLEET.map(() => null)); setSel(0) }} className="h-12 rounded-2xl glass font-black">↺ Neu</button>
              </div>
              <motion.button whileTap={{ scale: 0.97 }} disabled={placed.length < 5 || busy} onClick={ready_} data-testid="ships-ready"
                className="w-full h-14 rounded-2xl btn-gold font-black text-lg disabled:opacity-40">{placed.length < 5 ? `Noch ${5 - placed.length} Schiffe` : 'Bereit! ⚓'}</motion.button>
            </>
          )}
        </div>
      </div>
    )
  }

  const fleets = (m.state.fleets ?? {}) as Record<string, Ship[]>
  const oppFleetCells = new Set((fleets[opp.user_id] ?? []).flatMap(cellsOf))
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      {top}
      <div className="px-3 flex flex-col items-center gap-2 pb-safe" data-testid="table" data-turn={myTurn ? '1' : '0'}>
        <div className={`w-full rounded-2xl px-3 py-2 text-center font-black ${myTurn ? 'bg-cyan/20 text-cyan' : 'bg-white/5 text-muted'}`} data-testid="ships-status">
          {m.status !== 'playing' ? 'Schlacht vorbei' : myTurn ? `🎯 Du schießt!${m.settings.salvo ? ` (${m.state.left} Schüsse)` : ''}` : `${oppName} zielt …`}
          {m.status === 'playing' && left > 0 && <span className="ml-2 text-xs opacity-70">{left}s</span>}
        </div>
        <div className="text-xs font-bold text-muted self-start px-1">Gewässer von {oppName} · {5 - sunkOpp.length} Schiffe schwimmen</div>
        <Board size={31} onCell={myTurn ? shoot : undefined} testid="enemy" mark={(c) => shotMap.get(c)}>
          {(c) => {
            const r = shotMap.get(c)
            const isLast = last?.c === c
            return (
              <>
                {oppFleetCells.has(c) && !r && <span className="absolute inset-0.5 rounded-[3px] bg-white/20" />}
                {sunkCells.has(c) ? <span className="absolute inset-0.5 rounded-[3px] bg-[#7a0820] border border-loss" /> : null}
                <AnimatePresence>
                  {r === 'miss' && <motion.span initial={isLast ? { scale: 3, opacity: 0 } : false} animate={{ scale: 1, opacity: 1 }} className="w-2 h-2 rounded-full bg-white/70" />}
                  {(r === 'hit' || r === 'sunk') && <motion.span initial={isLast ? { scale: 0, rotate: -90 } : false} animate={{ scale: 1, rotate: 0 }} className="relative text-[18px] leading-none">🔥</motion.span>}
                </AnimatePresence>
              </>
            )
          }}
        </Board>
        <div className="w-full flex items-start gap-3 mt-1">
          <div>
            <div className="text-xs font-bold text-muted mb-1">Deine Flotte</div>
            <Board size={14}>
              {(c) => {
                const r = oppShotMap.get(c)
                return (
                  <>
                    {myCells.has(c) && <span className={`absolute inset-0 rounded-[2px] ${r && r !== 'miss' ? 'bg-loss' : ''}`} style={r && r !== 'miss' ? undefined : { background: hull.flat }} />}
                    {r === 'miss' && <span className="w-1 h-1 rounded-full bg-white/70" />}
                  </>
                )
              }}
            </Board>
          </div>
          <div className="flex-1 text-xs">
            <div className="font-bold text-muted mb-1">Gegner-Flotte</div>
            {FLEET.map((f, i) => {
              const sunkLens = sunkOpp.map((s) => +s.split(':')[0])
              const isSunk = sunkLens.filter((l) => l === f.len).length > FLEET.slice(0, i).filter((g) => g.len === f.len).length
              return (
                <div key={i} className={`flex items-center gap-1 ${isSunk ? 'opacity-40 line-through' : ''}`}>
                  <span className="flex gap-0.5">{Array.from({ length: f.len }, (_, k) => <span key={k} className={`w-2 h-2 rounded-sm ${isSunk ? 'bg-loss' : 'bg-[#c0c8d4]'}`} />)}</span>
                  <span>{f.name}</span>
                </div>
              )
            })}
            <div className="mt-2 text-muted">Du: {myShots.filter((s) => s[1] !== 'miss').length}/{myShots.length} Treffer · verloren: {sunkMine.length}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
