import { useState } from 'react'
import { motion } from 'framer-motion'
import { TopBar } from '../../components/ui'
import { BetPicker, CoinPill } from '../../components/Coins'
import { Wheel, WheelSeg, nextRotation } from '../../components/Wheel'
import { Die } from '../../components/Die'
import { useCasino } from './useCasino'
import { useAuth } from '../../lib/auth'
import { resolveDice } from '../../lib/cosmetics'
import { fx } from '../../lib/fx'
import { fmt } from '../../lib/levels'

function Result({ last, busy }: { last: { payout: number; bet: number } | null; busy: boolean }) {
  return (
    <div className="h-12 grid place-items-center" data-testid="game-result">
      {last && !busy && (
        <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={`font-black text-2xl ${last.payout > last.bet ? 'text-gold' : last.payout > 0 ? 'text-cyan' : 'text-white/60'}`}>
          {last.payout > 0 ? `+${fmt(last.payout)} Coins` : 'Leider verloren'}
        </motion.div>
      )}
    </div>
  )
}

// ───────── Glücksrad (Reihenfolge = SQL) ─────────
const MULTS = [0, 1.5, 0, 2, 0.5, 0, 1.2, 0, 1.5, 0, 5, 0.5, 0, 1.2, 0, 1.5]
const WSEGS: WheelSeg[] = MULTS.map((m, i) => ({
  label: m === 0 ? '✕' : `${String(m).replace('.', ',')}×`,
  color: m === 5 ? '#ffc83d' : m === 0 ? '#14171f' : i % 4 === 1 ? '#ffffff' : '#005ca9',
  text: m === 5 ? '#3a2600' : i % 4 === 1 && m !== 0 ? '#005ca9' : '#fff',
}))

export function WheelGame() {
  const { play, busy, last, coins } = useCasino('wheel')
  const [bet, setBet] = useState(20)
  const [rot, setRot] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const spin = async () => {
    setSpinning(true); fx.shake()
    const r = await play(bet, {}, 4300)
    if (!r) { setSpinning(false); return }
    setRot((x) => nextRotation(x, r.segment as number, MULTS.length))
    setTimeout(() => setSpinning(false), 4300)
  }
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col pb-safe">
      <TopBar back="/casino" title="Glücksrad" right={<CoinPill value={coins} />} />
      <div className="px-4 flex flex-col gap-3">
        <div className="pt-3"><Wheel segs={WSEGS} rotation={rot} spinning={spinning} size={310} /></div>
        <Result last={last} busy={busy} />
        <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
        <motion.button whileTap={{ scale: 0.96 }} disabled={busy || bet > coins} onClick={spin} data-testid="spin" className="h-16 rounded-2xl btn-gold font-black text-2xl disabled:opacity-40">
          {busy ? 'Dreht…' : 'DREHEN'}
        </motion.button>
      </div>
    </div>
  )
}

// ───────── Über/Unter 7 ─────────
const PICKS = [
  { k: 'under', l: 'Unter 7', m: '2,2×' },
  { k: 'seven', l: 'Genau 7', m: '5,5×' },
  { k: 'over', l: 'Über 7', m: '2,2×' },
]
export function OverUnder() {
  const { profile } = useAuth()
  const { play, busy, last, coins } = useCasino('overunder')
  const [bet, setBet] = useState(20)
  const [pick, setPick] = useState('under')
  const [dice, setDice] = useState([3, 4])
  const [rollKey, setRollKey] = useState(0)
  const go = async () => {
    fx.shake()
    const r = await play(bet, { pick }, 1100)
    if (!r) return
    setDice(r.dice as number[]); setRollKey((k) => k + 1); fx.roll()
  }
  const style = resolveDice(profile!.dice)
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col pb-safe">
      <TopBar back="/casino" title="Über/Unter 7" right={<CoinPill value={coins} />} />
      <div className="px-4 flex flex-col gap-3">
        <div className="glass rounded-[32px] py-10 flex flex-col items-center gap-4 mt-2 bg-[radial-gradient(circle_at_50%_40%,rgba(10,143,69,.5),transparent_70%)]">
          <div className="flex gap-6">{dice.map((v, i) => <Die key={i} value={v} style={style} size={92} rollKey={rollKey} />)}</div>
          <div className="font-mono font-black text-4xl" data-testid="ou-sum">{last && !busy ? (last.sum as number) : '?'}</div>
        </div>
        <Result last={last} busy={busy} />
        <div className="grid grid-cols-3 gap-2">
          {PICKS.map((p) => (
            <button key={p.k} type="button" onClick={() => setPick(p.k)} data-testid={`pick-${p.k}`}
              className={`h-16 rounded-2xl font-black flex flex-col items-center justify-center ${pick === p.k ? 'bg-white text-navy' : 'glass'}`}>
              {p.l}<span className={`text-xs ${pick === p.k ? 'text-hertha' : 'text-gold'}`}>{p.m}</span>
            </button>
          ))}
        </div>
        <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
        <motion.button whileTap={{ scale: 0.96 }} disabled={busy || bet > coins} onClick={go} data-testid="spin" className="h-16 rounded-2xl btn-gold font-black text-2xl disabled:opacity-40">
          {busy ? 'Rollt…' : 'WÜRFELN'}
        </motion.button>
      </div>
    </div>
  )
}

// ───────── Münzwurf ─────────
export function CoinFlip() {
  const { play, busy, last, coins } = useCasino('coinflip')
  const [bet, setBet] = useState(20)
  const [pick, setPick] = useState<'kopf' | 'zahl'>('kopf')
  const [rot, setRot] = useState(0)
  const go = async () => {
    fx.shake()
    const r = await play(bet, { pick }, 1800)
    if (!r) return
    const want = r.side === 'kopf' ? 0 : 180
    setRot((x) => x + 1800 + ((want - (x % 360) + 360) % 360))
  }
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col pb-safe">
      <TopBar back="/casino" title="Münzwurf" right={<CoinPill value={coins} />} />
      <div className="px-4 flex flex-col gap-3">
        <div className="py-10 grid place-items-center" style={{ perspective: 800 }}>
          <motion.div
            animate={{ rotateY: rot, y: busy ? [0, -120, 0] : 0 }}
            transition={{ duration: 1.7, ease: 'easeOut' }}
            className="relative w-44 h-44"
            style={{ transformStyle: 'preserve-3d' }}
            data-testid="coin"
          >
            {(['kopf', 'zahl'] as const).map((side, i) => (
              <div key={side} className="absolute inset-0 rounded-full grid place-items-center border-[6px] border-[#b8860b] bg-[radial-gradient(circle_at_35%_30%,#fff3c4,#ffc83d_45%,#b8860b)] shadow-[0_20px_40px_rgba(0,0,0,.5)]"
                style={{ backfaceVisibility: 'hidden', transform: i ? 'rotateY(180deg)' : undefined }}>
                <div className="w-[80%] h-[80%] rounded-full border-2 border-[#b8860b]/60 grid place-items-center">
                  {side === 'kopf' ? <span className="text-7xl">🐻</span> : <span className="text-7xl font-black text-[#7a5200]">1</span>}
                </div>
              </div>
            ))}
          </motion.div>
        </div>
        <Result last={last} busy={busy} />
        <div className="grid grid-cols-2 gap-2">
          {(['kopf', 'zahl'] as const).map((s) => (
            <button key={s} type="button" onClick={() => setPick(s)} data-testid={`pick-${s}`}
              className={`h-16 rounded-2xl font-black text-lg ${pick === s ? 'bg-white text-navy' : 'glass'}`}>
              {s === 'kopf' ? '🐻 Kopf' : '1 Zahl'}
            </button>
          ))}
        </div>
        <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
        <motion.button whileTap={{ scale: 0.96 }} disabled={busy || bet > coins} onClick={go} data-testid="spin" className="h-16 rounded-2xl btn-gold font-black text-2xl disabled:opacity-40">
          {busy ? 'Fliegt…' : 'WERFEN · 1,95×'}
        </motion.button>
      </div>
    </div>
  )
}
