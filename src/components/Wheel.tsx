import { PointerEvent, useEffect, useRef } from 'react'
import { animate, motion, useMotionValue, useMotionValueEvent } from 'framer-motion'
import { MIN_FLING, clampSpeed, flingSpeed, landing, turn } from '../lib/spin'
import { fx } from '../lib/fx'

export interface WheelSeg { label: string; color: string; text?: string }

/** Glücksrad: dreht auf `rotation`. Mit `onSpin` kann man es auch mit dem Finger anschubsen. */
export function Wheel({ segs, rotation, size = 300, spinning, duration = 4.2, center = 'BLN', onSpin }: { segs: WheelSeg[]; rotation: number; size?: number; spinning?: boolean; duration?: number; center?: string; onSpin?: () => Promise<unknown> }) {
  const n = segs.length
  const r = 100
  const a = (i: number) => ((i * 360) / n - 90) * (Math.PI / 180)
  const rot = useMotionValue(rotation)
  const run = useRef<{ stop: () => void } | null>(null)
  const free = useRef<number | null>(null) // Schwung, solange das Rad auf die Antwort vom Server wartet
  const drag = useRef<{ id: number; at: number; trail: { t: number; r: number }[] } | null>(null)
  useEffect(() => () => run.current?.stop(), [])

  // Klackern, wenn ein Feld am Zeiger vorbeikommt
  const tick = useRef({ seg: 0, t: 0 })
  useMotionValueEvent(rot, 'change', (x) => {
    const seg = Math.floor((x * n) / 360), now = performance.now()
    if (seg === tick.current.seg || now - tick.current.t < 45) return
    tick.current = { seg, t: now }
    fx.tick()
  })

  // Ergebnis ist da: von da, wo das Rad gerade steht, sauber auslaufen
  const shown = useRef(rotation)
  useEffect(() => {
    if (shown.current === rotation) return
    shown.current = rotation
    drag.current = null
    run.current?.stop()
    const v = free.current
    free.current = null
    if (!spinning) { rot.set(rotation); return }
    const { to, ease } = landing(rot.get(), rotation, duration, v)
    run.current = animate(rot, to, { duration, ease })
  }, [rotation, spinning, duration, rot])

  const angle = (e: PointerEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    return (Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2) * 180) / Math.PI
  }
  const down = (e: PointerEvent) => {
    if (!onSpin || drag.current || free.current !== null) return
    run.current?.stop()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, at: angle(e), trail: [{ t: e.timeStamp, r: rot.get() }] }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const now = angle(e), r = rot.get() + turn(d.at, now)
    d.at = now
    d.trail = [...d.trail.slice(-20), { t: e.timeStamp, r }]
    rot.set(r)
  }
  const coast = (v: number) => { run.current = animate(rot, rot.get() + v * 0.35, { duration: 0.9, ease: 'easeOut' }) }
  const up = (e: PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    const v = flingSpeed(d.trail, e.timeStamp)
    if (e.type === 'pointercancel' || !onSpin || Math.abs(v) < MIN_FLING) { if (v) coast(v); return }
    const speed = clampSpeed(v)
    free.current = speed
    run.current = animate(rot, rot.get() + speed * 60, { duration: 60, ease: 'linear' })
    // Kam kein Ergebnis (kein Netz, nichts gesetzt …), trudelt es einfach aus
    onSpin().catch(() => {}).finally(() => setTimeout(() => {
      if (free.current === null) return
      free.current = null
      run.current?.stop()
      coast(speed)
    }, 80))
  }

  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <div className="absolute left-1/2 -top-2 -translate-x-1/2 z-10 w-0 h-0 border-l-[14px] border-r-[14px] border-t-[26px] border-l-transparent border-r-transparent border-t-gold drop-shadow-[0_3px_6px_rgba(0,0,0,.6)]" />
      <motion.svg
        viewBox="-110 -110 220 220"
        width={size}
        height={size}
        style={{ rotate: rot, touchAction: onSpin ? 'none' : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        data-testid={onSpin ? 'wheel' : undefined}
        className={`rounded-full drop-shadow-[0_20px_40px_rgba(0,0,0,.5)] ${onSpin ? 'cursor-grab select-none' : ''}`}
      >
        <circle r="108" fill="#001127" stroke="#ffc83d" strokeWidth="4" />
        {segs.map((s, i) => {
          const x1 = Math.cos(a(i)) * r, y1 = Math.sin(a(i)) * r
          const x2 = Math.cos(a(i + 1)) * r, y2 = Math.sin(a(i + 1)) * r
          const mid = ((i + 0.5) * 360) / n
          return (
            <g key={i}>
              <path d={`M0 0 L${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2} Z`} fill={s.color} stroke="#001127" strokeWidth="1.5" />
              <text
                transform={`rotate(${mid}) translate(0 -${n > 30 ? r * 0.87 : n > 16 ? r * 0.78 : r * 0.68})`}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={n > 30 ? 8.5 : n > 16 ? 10.5 : n > 12 ? 11 : 14}
                fontWeight="900"
                fill={s.text ?? '#fff'}
                fontFamily="Outfit"
              >
                {s.label}
              </text>
            </g>
          )
        })}
        {segs.map((_, i) => (
          <circle key={i} cx={Math.cos(a(i)) * 104} cy={Math.sin(a(i)) * 104} r="2.6" fill="#fff" />
        ))}
        {n > 30 && <circle r="72" fill="#0b2a14" stroke="#ffc83d" strokeWidth="2" />}
        {n > 30 && Array.from({ length: 8 }, (_, i) => <path key={i} d="M0 0 L0 -68" stroke="#ffc83d" strokeWidth="3" transform={`rotate(${i * 45})`} />)}
        <circle r="18" fill="#005ca9" stroke="#fff" strokeWidth="3" />
        <text textAnchor="middle" dominantBaseline="middle" fontSize="12" fontWeight="900" fill="#fff" fontFamily="Outfit">{center}</text>
      </motion.svg>
    </div>
  )
}

export function nextRotation(prev: number, target: number, n: number) {
  const seg = 360 / n
  const want = (360 - (target + 0.5) * seg + 360) % 360
  const delta = (want - (((prev % 360) + 360) % 360) + 360) % 360
  return prev + 5 * 360 + delta
}

export const SpinHint = () => <div className="text-sm font-bold text-muted">👆 Mit dem Finger anschubsen oder Knopf drücken</div>
