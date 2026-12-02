import { useEffect, useRef, useState } from 'react'
import { animate, motion } from 'framer-motion'
import { fmt } from '../lib/levels'

export function CoinIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <circle cx="12" cy="12" r="11" fill="#ffc83d" stroke="#b8860b" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="7.5" fill="none" stroke="#b8860b" strokeWidth="1.2" />
      <text x="12" y="16" textAnchor="middle" fontSize="10" fontWeight="900" fill="#7a5200" fontFamily="Outfit">B</text>
    </svg>
  )
}

/** Zählt animiert hoch/runter */
export function CoinCount({ value, className = '' }: { value: number; className?: string }) {
  const [shown, setShown] = useState(value)
  const prev = useRef(value)
  const [flash, setFlash] = useState<'up' | 'down' | null>(null)
  useEffect(() => {
    if (prev.current === value) return
    setFlash(value > prev.current ? 'up' : 'down')
    const c = animate(prev.current, value, { duration: 0.8, onUpdate: (v) => setShown(Math.round(v)) })
    prev.current = value
    const t = setTimeout(() => setFlash(null), 900)
    return () => { c.stop(); clearTimeout(t) }
  }, [value])
  return (
    <span className={`font-mono font-black transition-colors ${flash === 'up' ? 'text-win' : flash === 'down' ? 'text-loss' : ''} ${className}`} data-testid="coins">
      {fmt(shown)}
    </span>
  )
}

export function CoinPill({ value }: { value: number }) {
  return (
    <motion.div layout className="flex items-center gap-1.5 glass rounded-full pl-1.5 pr-3 h-9">
      <CoinIcon size={22} />
      <CoinCount value={value} className="text-[15px]" />
    </motion.div>
  )
}

const CHIPS = [10, 50, 100, 500, 1000]
export function BetPicker({ bet, setBet, max, disabled }: { bet: number; setBet: (n: number) => void; max: number; disabled?: boolean }) {
  return (
    <div className="glass rounded-2xl p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm text-muted font-bold">Einsatz</span>
        <span className="flex items-center gap-1.5"><CoinIcon /><span className="font-mono font-black text-xl" data-testid="bet">{fmt(bet)}</span></span>
      </div>
      <div className="flex gap-1.5">
        <button type="button" disabled={disabled} onClick={() => setBet(Math.max(1, Math.floor(bet / 2)))} className="flex-1 h-10 rounded-xl bg-white/10 font-black text-sm">½</button>
        {CHIPS.map((c) => (
          <button
            key={c}
            type="button"
            disabled={disabled || c > max}
            onClick={() => setBet(c)}
            className={`flex-1 h-10 rounded-xl font-black text-sm disabled:opacity-30 ${bet === c ? 'bg-gold text-night' : 'bg-white/10'}`}
          >
            {c >= 1000 ? `${c / 1000}k` : c}
          </button>
        ))}
        <button type="button" disabled={disabled} onClick={() => setBet(Math.max(1, Math.min(max, bet * 2)))} className="flex-1 h-10 rounded-xl bg-white/10 font-black text-sm">2×</button>
      </div>
    </div>
  )
}
