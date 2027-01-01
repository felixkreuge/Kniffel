// Ein Seegebiet: Meer, Schiffe, Einschläge, Zielen. Neue Schüsse aus dem Spielstand werden hier als Flug + Einschlag gezeigt.
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { fx } from '../../../lib/fx'
import { area, cells, type Ship, type Special } from '../../../games/ships/rules'
import { SEA, art, klasse } from './art'
import { Effects } from './effects'

export type Shot = [number, string]
export type Aim = Special | 'shot'
export interface BoardHandle { launch: (kind: Aim, cell: number) => void }
const FLIGHT = 480
const at = (c: number): [number, number] => [(c % 10) + 0.5, Math.floor(c / 10) + 0.5]
export const coord = (c: number) => `${'ABCDEFGHIJ'[c % 10]}${Math.floor(c / 10) + 1}`

export function ShipImg({ s, skin, wreck, className = '' }: { s: Ship; skin: string; wreck?: boolean; className?: string }) {
  const v = s.dir === 'v'
  return (
    <div data-ship={`${s.len}:${s.x}:${s.y}:${s.dir}`} className={`absolute pointer-events-none ${className}`} style={{ left: `${s.x * 10}%`, top: `${s.y * 10}%`, width: `${s.len * 10}%`, height: '10%', transformOrigin: '0 0', transform: v ? 'rotate(90deg) translateY(-100%)' : undefined }}>
      <img src={art(skin, klasse(s), s.dir)} alt="" draggable={false} className={`w-full h-full select-none ${wreck ? 'ship-wreck' : ''}`} />
    </div>
  )
}

/** Versenkt: nur Brandflecken und Rauch, damit man das Wrack sieht */
const Burnt = ({ c }: { c: number }) => (
  <span className="absolute sea-cell pointer-events-none" style={{ left: `${(c % 10) * 10}%`, top: `${Math.floor(c / 10) * 10}%` }}>
    <span className="absolute inset-[8%] rounded-full" style={{ background: 'radial-gradient(circle at 45% 55%,rgba(255,120,30,.95) 0 9%,rgba(120,30,8,.85) 20%,rgba(8,6,6,.8) 38%,transparent 66%)' }} />
  </span>
)
const Fire = ({ c, live }: { c: number; live: boolean }) => (
  <span className="absolute sea-cell pointer-events-none" style={{ left: `${(c % 10) * 10}%`, top: `${Math.floor(c / 10) * 10}%` }}>
    <span className="absolute inset-[4%] rounded-full" style={{ background: 'radial-gradient(circle,rgba(10,6,4,.92) 0 34%,rgba(40,16,6,.7) 52%,transparent 72%)' }} />
    <svg viewBox="0 0 24 24" className={`absolute inset-[6%] ${live ? 'flame' : ''}`}>
      <path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2.500-7 1.500 1 2 2 2.200 3.200C12.500 8 12.500 5 12 2z" fill="#ff5a14" />
      <path d="M12 9c.6 2.600 3.200 3.500 3.200 6.400a3.200 3.200 0 0 1-6.400 0c0-1.700 1-2.300 1.500-3.800.8.700 1 1.200 1.100 1.900.5-1.200.7-2.700.6-4.500z" fill="#ffc83d" />
    </svg>
  </span>
)
const Miss = ({ c }: { c: number }) => (
  <span className="absolute sea-cell pointer-events-none grid place-items-center" style={{ left: `${(c % 10) * 10}%`, top: `${Math.floor(c / 10) * 10}%` }}>
    <span className="w-[62%] h-[62%] rounded-full grid place-items-center" style={{ background: 'radial-gradient(circle,rgba(0,20,45,.55) 0 38%,rgba(235,248,255,.75) 46% 56%,rgba(235,248,255,.18) 64%,transparent 72%)' }}>
      <span className="w-[26%] h-[26%] rounded-full bg-white" />
    </span>
  </span>
)

interface Props {
  handle?: Ref<BoardHandle>
  testid?: string
  big: boolean
  skin: string
  /** Bekannte Schiffe: eigene Flotte oder (am Ende) die des Gegners */
  ships: Ship[]
  /** Versenkte Schiffe laut Server */
  sunk: Ship[]
  ghost?: boolean
  shots: Shot[]
  lastKind: Aim
  /** So viele der letzten Schüsse beim Öffnen nochmal zeigen */
  replay?: number
  fromTop?: boolean
  safe?: Set<number>
  scans?: [number, number][]
  aim?: Aim | null
  /** Geplante Schüsse der nächsten Salve (Seeschlacht) */
  plans?: number[][]
  /** Ende: nicht gefundene Schiffe tauchen auf */
  reveal?: boolean
  onFire?: (c: number) => void
  onImpact?: (r: { res: string; ship?: Ship; n: number }) => void
  onBusy?: (b: boolean) => void
  onTap?: () => void
}

const Marks = memo(function Marks({ shots, sunkSet, big }: { shots: Shot[]; sunkSet: Set<number>; big: boolean }) {
  return <>{shots.map(([c, r]) => (r === 'miss' ? <Miss key={c} c={c} /> : sunkSet.has(c) ? <Burnt key={c} c={c} /> : <Fire key={c} c={c} live={big} />))}</>
})
const Cells = memo(function Cells({ testid, map, safe }: { testid?: string; map: Map<number, string>; safe?: Set<number> }) {
  return <>{Array.from({ length: 100 }, (_, c) => <div key={c} className="sea-cell absolute" style={{ left: `${(c % 10) * 10}%`, top: `${Math.floor(c / 10) * 10}%` }}
    data-testid={testid ? `${testid}-${c}` : undefined} data-shot={map.get(c)} data-safe={safe?.has(c) ? '1' : undefined} />)}</>
})

export function SeaBoard(p: Props) {
  const { shots, big, aim, safe } = p
  const cv = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const eff = useRef<Effects | null>(null)
  const launched = useRef(0)
  const batches = useRef(0)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const queued = useRef(Math.max(0, shots.length - (p.replay ?? 0)))
  const [shown, setShown] = useState(queued.current)
  const cb = useRef(p); cb.current = p

  useEffect(() => { eff.current = new Effects(cv.current!); return () => { eff.current?.stop() } }, [])

  const launch = useCallback((kind: Aim, cell: number) => {
    launched.current = Date.now()
    const [x, y] = at(cell)
    if (kind === 'radar') { fx.sonar(); return }
    if (kind === 'torpedo') { fx.torpedo(); return }
    fx.cannon()
    if (kind === 'bomb') area('bomb', cell).forEach((c) => eff.current?.shell(...at(c), FLIGHT / 1000, cb.current.fromTop))
    else eff.current?.shell(x, y, FLIGHT / 1000, cb.current.fromTop)
  }, [])
  useImperativeHandle(p.handle, () => ({ launch }), [launch])

  // Neue Schüsse: fliegen lassen, dann nacheinander einschlagen
  useEffect(() => {
    if (shots.length < queued.current) { queued.current = shots.length; setShown(shots.length); return } // neue Partie
    if (shots.length === queued.current) return
    const from = queued.current, fresh = shots.slice(from), kind = fresh.length === 1 && p.lastKind === 'radar' ? 'shot' : p.lastKind
    queued.current = shots.length
    if (!batches.current++) cb.current.onBusy?.(true)
    const first = Date.now() - launched.current > 3000
    if (first) { if (kind === 'bomb') { fx.cannon(); fresh.forEach(([c]) => eff.current?.shell(...at(c), FLIGHT / 1000, cb.current.fromTop)) } else launch(kind, fresh[0][0]) }
    const wait = kind === 'torpedo' ? 0 : Math.max(0, FLIGHT - (Date.now() - launched.current))
    launched.current = 0
    const step = kind === 'torpedo' ? 120 : kind === 'bomb' ? 70 : 160
    if (kind === 'torpedo') { const [x, y] = at(fresh[fresh.length - 1][0]); eff.current?.torpedo(y, x, (fresh.length * step) / 1000 + 0.1) }
    let hits = 0
    fresh.forEach(([c, r], i) => timers.current.push(setTimeout(() => {
      const [x, y] = at(c), last = i === fresh.length - 1
      setShown(from + i + 1)
      if (r === 'miss') { if (kind !== 'torpedo' || last) { eff.current?.splash(x, y); fx.splash() } }
      else {
        hits++
        const ship = r === 'sunk' ? cb.current.sunk.find((s) => cells(s).includes(c)) : undefined
        if (ship) { eff.current?.sink(cells(ship).map(at)); fx.sink() } else { eff.current?.boom(x, y); fx.boom() }
        const k = ship ? 7 : 4
        box.current?.animate?.([0, -k, k, -k * 0.6, k * 0.5, 0].map((d, n) => ({ transform: `translate(${d}px,${n % 2 ? d * 0.5 : -d * 0.4}px)` })), { duration: ship ? 520 : 300 })
        cb.current.onImpact?.({ res: r, ship, n: hits })
      }
      if (last) {
        if (!hits) cb.current.onImpact?.({ res: 'miss', n: 0 })
        timers.current.push(setTimeout(() => { if (!--batches.current) cb.current.onBusy?.(false) }, r === 'sunk' ? 1500 : r === 'miss' ? 550 : 800))
      }
    }, wait + i * step)))
  }, [shots, p.lastKind, launch])
  useEffect(() => { const t = timers.current; return () => t.forEach(clearTimeout) }, [])

  const visible = useMemo(() => shots.slice(0, shown), [shots, shown])
  const gone = useMemo(() => { const set = new Set(visible.filter((s) => s[1] === 'sunk').map((s) => s[0])); return p.sunk.filter((s) => cells(s).some((c) => set.has(c))) }, [visible, p.sunk])
  const goneCells = useMemo(() => new Set(gone.flatMap(cells)), [gone])
  const map = useMemo(() => new Map(shots), [shots])
  const isGone = (s: Ship) => goneCells.has(s.y * 10 + s.x)

  // ── Zielen: Finger auflegen, schieben, loslassen = Feuer ──
  const [target, setTarget] = useState<number | null>(null)
  const cellAt = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 10, y = ((e.clientY - r.top) / r.height) * 10
    return x < -0.5 || y < -0.5 || x > 10.5 || y > 10.5 ? null : Math.max(0, Math.min(9, Math.floor(y))) * 10 + Math.max(0, Math.min(9, Math.floor(x)))
  }
  const covers = target === null || !aim ? [] : area(aim, target)
  const valid = (c: number) => !!aim && area(aim, c).some((z) => !map.has(z) && !(aim === 'shot' && safe?.has(z)))
  const move = (e: React.PointerEvent) => { if (target === null && e.type !== 'pointerdown') return; const c = cellAt(e); if (c !== target) { setTarget(c); if (c !== null) fx.tick() } }
  const up = (e: React.PointerEvent) => { const c = cellAt(e); setTarget(null); if (target !== null && c !== null && valid(c)) p.onFire?.(c) }
  const good = target !== null && valid(target)
  const [tx, ty] = target === null ? [0, 0] : [target % 10, Math.floor(target / 10)]

  return (
    <div className={`relative w-full aspect-square select-none ${big ? 'z-10' : ''}`} style={{ touchAction: aim ? 'none' : undefined }} data-testid={p.testid}
      onClick={big ? undefined : p.onTap}
      onPointerDown={aim ? (e) => { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* egal */ } move(e) } : undefined}
      onPointerMove={aim ? move : undefined} onPointerUp={aim ? up : undefined} onPointerCancel={() => setTarget(null)}>
      <div ref={box} className={`absolute inset-0 overflow-clip border border-cyan/30 bg-[#062a4a] ${big ? 'rounded-2xl' : 'rounded-xl'}`}>
        <div className={`sea ${big ? 'sea-move' : ''}`} style={{ backgroundImage: `url(${SEA})` }} />
        <div className="absolute inset-0 sea-grid" />
        {p.ships.map((s) => <ShipImg key={`${s.x}-${s.y}`} s={s} skin={p.skin} wreck={isGone(s)} className={p.reveal && !isGone(s) ? 'ship-found' : p.ghost && !isGone(s) ? 'opacity-55' : ''} />)}
        {gone.filter((s) => !p.ships.some((o) => o.x === s.x && o.y === s.y)).map((s) => <ShipImg key={`w${s.x}-${s.y}`} s={s} skin={p.skin} wreck />)}
        {big && safe && [...safe].map((c) => <span key={c} className="absolute sea-cell grid place-items-center pointer-events-none" style={{ left: `${(c % 10) * 10}%`, top: `${Math.floor(c / 10) * 10}%` }}><span className="w-1 h-1 rounded-full bg-white/45" /></span>)}
        {p.scans?.map(([c, n]) => {
          const x0 = Math.max(0, (c % 10) - 1), y0 = Math.max(0, Math.floor(c / 10) - 1), x1 = Math.min(9, (c % 10) + 1), y1 = Math.min(9, Math.floor(c / 10) + 1)
          return (
            <span key={`r${c}`} className="absolute rounded-md border-2 border-win/80 overflow-hidden pointer-events-none" data-testid={p.testid ? `${p.testid}-scan` : undefined} data-found={n}
              style={{ left: `${x0 * 10}%`, top: `${y0 * 10}%`, width: `${(x1 - x0 + 1) * 10}%`, height: `${(y1 - y0 + 1) * 10}%` }}>
              <span className="absolute inset-0 bg-win/15" /><span className="sonar-ping" />
              {big && <span className="absolute top-0 right-0 bg-win text-night font-mono font-black text-xs px-1.5 rounded-bl-md">{n}</span>}
            </span>
          )
        })}
        <Marks shots={visible} sunkSet={goneCells} big={big} />
        {p.plans?.map((cs, i) => cs.map((c) => (
          <span key={`p${i}-${c}`} className="absolute sea-cell grid place-items-center pointer-events-none" data-testid="planned" style={{ left: `${(c % 10) * 10}%`, top: `${Math.floor(c / 10) * 10}%` }}>
            <svg viewBox="0 0 24 24" className="w-[92%] h-[92%]" fill="none" stroke="#ffc83d" strokeWidth="2.6" strokeLinecap="round"><circle cx="12" cy="12" r="7" fill="rgba(4,18,40,.55)" /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" /><circle cx="12" cy="12" r="1.2" fill="#ffc83d" /></svg>
          </span>
        )))}
        {target !== null && (
          <>
            <span className={`absolute top-0 bottom-0 w-[10%] ${good ? 'bg-white/12' : 'bg-loss/15'}`} style={{ left: `${tx * 10}%` }} />
            <span className={`absolute left-0 right-0 h-[10%] ${good ? 'bg-white/12' : 'bg-loss/15'}`} style={{ top: `${ty * 10}%` }} />
            {covers.map((c) => <span key={c} className={`absolute sea-cell border-2 rounded-[4px] ${good ? 'border-gold bg-gold/30' : 'border-loss bg-loss/30'}`} style={{ left: `${(c % 10) * 10}%`, top: `${Math.floor(c / 10) * 10}%` }} />)}
          </>
        )}
        <Cells testid={p.testid} map={map} safe={safe} />
        <canvas ref={cv} className="absolute inset-0 w-full h-full pointer-events-none" />
      </div>
      {target !== null && (
        <span className={`absolute z-20 -translate-x-1/2 rounded-xl px-3 py-1 font-mono font-black text-lg shadow-lg pointer-events-none ${good ? 'bg-gold text-night' : 'bg-loss text-white'}`}
          style={{ left: `${Math.min(88, Math.max(12, tx * 10 + 5))}%`, top: ty > 2 ? `${ty * 10 - 22}%` : `${ty * 10 + 24}%` }}>{aim === 'torpedo' ? `Reihe ${ty + 1}` : coord(target)}</span>
      )}
    </div>
  )
}
