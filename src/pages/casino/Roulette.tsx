import { useState } from 'react'
import { motion } from 'framer-motion'
import { TopBar, useToast } from '../../components/ui'
import { CoinIcon, CoinPill } from '../../components/Coins'
import { SpinHint, Wheel, WheelSeg, nextRotation } from '../../components/Wheel'
import { useCasino } from './useCasino'
import { fx } from '../../lib/fx'
import { fmt } from '../../lib/levels'

const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])
const colorOf = (n: number) => (n === 0 ? '#0a8f45' : REDS.has(n) ? '#d62839' : '#14171f')
const SEGS: WheelSeg[] = ORDER.map((n) => ({ label: String(n), color: colorOf(n) }))
const CHIPS = [1, 5, 25, 100, 500]

type Bet = { type: string; value?: number; amount: number }
const key = (b: { type: string; value?: number }) => `${b.type}:${b.value ?? ''}`

export function Roulette() {
  const { play, busy, last, coins } = useCasino('roulette')
  const toast = useToast()
  const [chip, setChip] = useState(5)
  const [bets, setBets] = useState<Record<string, Bet>>({})
  const [rot, setRot] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [history, setHistory] = useState<number[]>([])
  const total = Object.values(bets).reduce((a, b) => a + b.amount, 0)

  const place = (type: string, value?: number) => {
    if (busy) return
    if (total + chip > coins) return
    fx.hold()
    const k = key({ type, value })
    setBets((b) => ({ ...b, [k]: { type, value, amount: (b[k]?.amount ?? 0) + chip } }))
  }
  const spin = async () => {
    if (busy || spinning) return
    if (!total) { toast('Erst Chips setzen'); return }
    setSpinning(true)
    fx.shake()
    const r = await play(null, { bets: Object.values(bets) }, 4300)
    if (!r) { setSpinning(false); return }
    const n = r.number as number
    setRot((x) => nextRotation(x, ORDER.indexOf(n), ORDER.length))
    setTimeout(() => { setSpinning(false); setHistory((h) => [n, ...h].slice(0, 12)) }, 4300)
  }

  const Cell = ({ type, value, label, cls = '', bg }: { type: string; value?: number; label: string; cls?: string; bg?: string }) => {
    const b = bets[key({ type, value })]
    const hit = last && !busy && isWin(type, value, last.number as number)
    return (
      <button
        type="button"
        onClick={() => place(type, value)}
        data-testid={`bet-${type}${value ?? ''}`}
        className={`relative grid place-items-center font-black text-[12px] rounded-md border border-white/20 ${cls} ${hit ? 'ring-2 ring-gold z-10' : ''}`}
        style={{ background: bg }}
      >
        {label}
        {b && (
          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-gold text-night text-[9px] font-black grid place-items-center border border-white shadow">
            {b.amount >= 1000 ? `${Math.floor(b.amount / 1000)}k` : b.amount}
          </motion.span>
        )}
      </button>
    )
  }

  const res = last?.number as number | undefined
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col pb-safe">
      <TopBar back="/casino" title="Roulette" right={<CoinPill value={coins} />} />
      <div className="px-3 flex flex-col gap-3">
        <div className="relative">
          <Wheel segs={SEGS} rotation={rot} spinning={spinning} size={250} onSpin={busy || spinning ? undefined : spin} />
          <div className="absolute right-0 top-0 flex flex-col gap-1">
            {history.map((n, i) => (
              <span key={i} className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-black border border-white/30" style={{ background: colorOf(n), opacity: 1 - i * 0.07 }}>{n}</span>
            ))}
          </div>
        </div>
        <div className="h-9 grid place-items-center" data-testid="roulette-result">
          {!last && !busy && <SpinHint />}
          {last && res !== undefined && !busy && (
            <motion.div initial={{ scale: 0.5 }} animate={{ scale: 1 }} className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-full grid place-items-center font-black" style={{ background: colorOf(res) }}>{res}</span>
              <span className={`font-black text-xl ${last.payout ? 'text-gold' : 'text-white/60'}`}>{last.payout ? `+${fmt(last.payout)}` : 'Nix'}</span>
            </motion.div>
          )}
        </div>

        {/* Tisch: 0 + 12 Spalten × 3 Reihen */}
        <div className="flex gap-[3px]">
          <Cell type="number" value={0} label="0" cls="w-7" bg="#0a8f45" />
          <div className="flex-1 grid grid-cols-12 grid-rows-3 gap-[3px]">
            {[3, 2, 1].flatMap((row) =>
              Array.from({ length: 12 }, (_, c) => {
                const n = c * 3 + row
                return <Cell key={n} type="number" value={n} label={String(n)} cls="h-9" bg={colorOf(n)} />
              }),
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-[3px]">
          <Cell type="dozen" value={1} label="1–12" cls="h-9" bg="#0b3d2a" />
          <Cell type="dozen" value={2} label="13–24" cls="h-9" bg="#0b3d2a" />
          <Cell type="dozen" value={3} label="25–36" cls="h-9" bg="#0b3d2a" />
        </div>
        <div className="grid grid-cols-6 gap-[3px]">
          <Cell type="low" label="1–18" cls="h-9" bg="#0b3d2a" />
          <Cell type="even" label="Gerade" cls="h-9 text-[10px]" bg="#0b3d2a" />
          <Cell type="red" label="◆" cls="h-9 text-lg" bg="#d62839" />
          <Cell type="black" label="◆" cls="h-9 text-lg" bg="#14171f" />
          <Cell type="odd" label="Ungerade" cls="h-9 text-[9px]" bg="#0b3d2a" />
          <Cell type="high" label="19–36" cls="h-9" bg="#0b3d2a" />
        </div>

        <div className="flex items-center gap-2">
          {CHIPS.map((c) => (
            <button key={c} type="button" onClick={() => setChip(c)} className={`flex-1 h-11 rounded-full font-black text-sm border-[3px] border-dashed ${chip === c ? 'bg-gold text-night border-white scale-110' : 'bg-hertha border-white/50'} transition-transform`}>
              {c}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={busy || !total} onClick={() => setBets({})} className="h-14 px-4 rounded-2xl bg-white/10 font-bold disabled:opacity-40">Löschen</button>
          <motion.button whileTap={{ scale: 0.96 }} disabled={busy || !total} onClick={spin} data-testid="spin" className="flex-1 h-14 rounded-2xl btn-gold font-black text-xl disabled:opacity-40 flex items-center justify-center gap-2">
            {busy ? 'Rien ne va plus…' : <>DREHEN · <CoinIcon /> {fmt(total)}</>}
          </motion.button>
        </div>
        <p className="text-[11px] text-muted text-center mb-4">Zahl 36× · Dutzend 3× · Rot/Schwarz, Gerade/Ungerade, 1–18/19–36 je 2× (Auszahlung inkl. Einsatz)</p>
      </div>
    </div>
  )
}

function isWin(type: string, value: number | undefined, n: number) {
  switch (type) {
    case 'number': return n === value
    case 'red': return REDS.has(n)
    case 'black': return n > 0 && !REDS.has(n)
    case 'even': return n > 0 && n % 2 === 0
    case 'odd': return n % 2 === 1
    case 'low': return n >= 1 && n <= 18
    case 'high': return n >= 19
    case 'dozen': return n >= (value! - 1) * 12 + 1 && n <= value! * 12
  }
  return false
}
