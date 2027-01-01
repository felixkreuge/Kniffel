import { memo, useEffect, useRef, useState } from 'react'
import { DiceStyle, finishBackground } from '../lib/cosmetics'

const PIPS: Record<number, number[]> = {
  1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
}
// Würfelwert → Drehung, damit dieser Wert vorne liegt
const SHOW: Record<number, [number, number]> = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] }
const FACES: { v: number; t: string }[] = [
  { v: 1, t: '' }, { v: 6, t: 'rotateY(180deg)' }, { v: 3, t: 'rotateY(90deg)' },
  { v: 4, t: 'rotateY(-90deg)' }, { v: 2, t: 'rotateX(90deg)' }, { v: 5, t: 'rotateX(-90deg)' },
]

export function Face({ value, style, size }: { value: number; style: DiceStyle; size: number }) {
  const bg = finishBackground(style)
  return (
    <div
      className="die-face"
      style={{
        background: bg,
        boxShadow: `inset 0 0 ${size * 0.12}px rgba(0,0,0,.35), inset 0 ${size * 0.04}px ${size * 0.05}px rgba(255,255,255,.25)`,
        border: style.finish === 'glass' ? '1px solid rgba(255,255,255,.35)' : '1px solid rgba(0,0,0,.15)',
      }}
    >
      {style.pipStyle === 'numbers' ? (
        <span style={{ color: style.pip, fontSize: size * 0.56, fontWeight: 900, lineHeight: 1, fontFamily: 'var(--font-mono)' }}>{value}</span>
      ) : (
        <div className="pips">
          {Array.from({ length: 9 }, (_, i) =>
            PIPS[value]?.includes(i) ? (
              style.pipStyle === 'peaks' ? (
                <Peak key={i} color={style.pip} size={size * 0.26} />
              ) : style.pipStyle === 'stars' ? (
                <span key={i} style={{ color: style.pip, fontSize: size * 0.2, placeSelf: 'center', lineHeight: 1 }}>★</span>
              ) : style.pipStyle === 'skulls' ? (
                <Skull key={i} color={style.pip} size={size * 0.23} />
              ) : (
                <span
                  key={i}
                  className="pip"
                  style={{ background: style.pip, boxShadow: `inset 0 ${size * 0.02}px ${size * 0.03}px rgba(0,0,0,.45)` }}
                />
              )
            ) : (
              <span key={i} />
            ),
          )}
        </div>
      )}
    </div>
  )
}

/** Berg: füllt sein Feld fast ganz aus, damit man die Augen gut zählen kann */
function Peak({ color, size }: { color: string; size: number }) {
  return <svg viewBox="0 0 20 20" width={size} height={size} style={{ placeSelf: 'center' }} aria-hidden><path d="M10 2.500 18.500 16.500h-17Z" fill={color} stroke={color} strokeWidth="2" strokeLinejoin="round" /></svg>
}

function Skull({ color, size }: { color: string; size: number }) {
  return <svg viewBox="0 0 20 20" width={size} height={size} style={{ placeSelf: 'center' }} aria-hidden><path fillRule="evenodd" fill={color} d="M10 1C5 1 2 4.5 2 8.5c0 2.6 1.2 4.3 3 5.3V17c0 1 .7 2 2 2h6c1.3 0 2-1 2-2v-3.200c1.800-1 3-2.700 3-5.3C18 4.5 15 1 10 1ZM6.700 7a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400Zm6.600 0a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400ZM10 11.500l1.200 2.300H8.800Z" /></svg>
}

interface DieProps {
  value: number
  style: DiceStyle
  size?: number
  /** Wechselt bei jedem Wurf → Würfel dreht sich */
  rollKey?: number
  held?: boolean
  ghost?: boolean
  onClick?: () => void
  label?: string
}

export const Die = memo(function Die({ value, style, size = 56, rollKey = 0, held, ghost, onClick, label }: DieProps) {
  const spins = useRef({ x: 0, y: 0 })
  const lastKey = useRef(rollKey)
  const [, force] = useState(0)
  useEffect(() => {
    if (rollKey !== lastKey.current) {
      lastKey.current = rollKey
      if (!held) {
        spins.current.x += 720 * (Math.random() < 0.5 ? 1 : -1)
        spins.current.y += 720 + 360 * Math.floor(Math.random() * 2)
        force((n) => n + 1)
      }
    }
  }, [rollKey, held])
  const v = value >= 1 && value <= 6 ? value : 1
  const [rx, ry] = SHOW[v]
  const half = size / 2
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label ?? `Würfel ${value}${held ? ', gehalten' : ''}`}
      aria-pressed={held}
      className="die-scene relative shrink-0 outline-none"
      style={{ width: size, height: size, opacity: ghost ? 0.35 : 1, transition: 'transform 200ms, opacity 300ms' }}
    >
      <div
        className="die"
        style={{ transform: `translateZ(-${half}px) rotateX(${rx + spins.current.x}deg) rotateY(${ry + spins.current.y}deg)` }}
      >
        {FACES.map((f) => (
          <div key={f.v} className="absolute inset-0" style={{ transform: `${f.t} translateZ(${half}px)`, backfaceVisibility: 'hidden' }}>
            <Face value={f.v} style={style} size={size} />
          </div>
        ))}
      </div>
    </button>
  )
})
