import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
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

// ───────── Glücksrad 2.0 (Reihenfolge = SQL) ─────────
// -1 = Bonusrad, -2 = Nochmal
const MULTS = [0, 1.5, 0.5, -2, 2, 0, 0.5, 1.5, 0, -1, 0.5, 3, 0, 1.5, 0.5, 2, 0, -2, 0.5, 1.5, 0, 0.5, -1, 0]
const BONUS = [2, 2, 3, 2, 3, 2, 10, 2, 3, 2, 2, 2]
const WSEGS: WheelSeg[] = MULTS.map((m, i) => {
  if (m === -1) return { label: '⭐', color: '#ffc83d', text: '#3a2600' }
  if (m === -2) return { label: '🔁', color: '#3fd0ff', text: '#001127' }
  if (m === 0) return { label: '✕', color: '#14171f' }
  if (m === 0.5) return { label: '½', color: '#2a3550' }
  if (m === 3) return { label: '3×', color: '#ff4d6d' }
  return { label: `${String(m).replace('.', ',')}×`, color: i % 2 ? '#ffffff' : '#005ca9', text: i % 2 ? '#005ca9' : '#fff' }
})
const BSEGS: WheelSeg[] = BONUS.map((m, i) => ({ label: `${m}×`, color: m === 10 ? '#ff4d6d' : i % 2 ? '#fff3c4' : '#ffc83d', text: m === 10 ? '#fff' : '#3a2600' }))
const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Ticks, die zum Ende hin langsamer werden – wie ein echtes Rad */
function ticks(duration: number, n = 34) {
  for (let i = 0; i < n; i++) {
    const t = duration * (1 - Math.pow(1 - i / n, 2.4))
    setTimeout(() => fx.tick(), t * 1000)
  }
}

export function WheelGame() {
  const { play, busy, last, coins } = useCasino('wheel')
  const [bet, setBet] = useState(20)
  const [rot, setRot] = useState(0)
  const [brot, setBrot] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [dur, setDur] = useState(4.2)
  const [bonusOpen, setBonusOpen] = useState(false)
  const [bSpin, setBSpin] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const timeline = (r: { spins?: number[]; bonus?: number }) => {
    const n = r.spins?.length ?? 1
    return 4300 + (n - 1) * 3300 + (r.bonus !== undefined ? 5200 : 0)
  }
  const spin = async () => {
    setNote(null); fx.shake()
    const r = await play(bet, {}, (x) => timeline(x as { spins?: number[]; bonus?: number }) + 200)
    if (!r) return
    const spins = (r.spins as number[]) ?? [r.segment as number]
    for (let i = 0; i < spins.length; i++) {
      const d = i === 0 ? 4.2 : 2.6
      setDur(d); setSpinning(true)
      setRot((x) => nextRotation(x, spins[i], MULTS.length))
      ticks(d)
      await sleepMs(d * 1000 + 100)
      if (MULTS[spins[i]] === -2 && i < spins.length - 1) {
        setNote('🔁 Nochmal gratis!'); fx.score()
        await sleepMs(600)
        setNote(null)
      }
    }
    if (r.bonus !== undefined) {
      setNote('⭐ BONUSRAD!'); fx.kniffel()
      setBonusOpen(true)
      await sleepMs(900)
      setBSpin(true)
      setBrot((x) => nextRotation(x, r.bonus as number, BONUS.length))
      ticks(3.6, 26)
      await sleepMs(3800)
      setNote(`⭐ ${r.mult}× Bonus!`)
      setTimeout(() => { setBonusOpen(false); setBSpin(false) }, 1400)
    }
    setSpinning(false)
  }

  const pct = (m: number) => MULTS.filter((x) => x === m).length
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col pb-safe">
      <TopBar back="/casino" title="Glücksrad" right={<CoinPill value={coins} />} />
      <div className="px-4 flex flex-col gap-3">
        <div className="relative pt-3">
          {/* Lichterkranz */}
          <div className="absolute inset-x-0 top-1 mx-auto rounded-full pointer-events-none" style={{ width: 330, height: 330, boxShadow: busy ? '0 0 60px rgba(255,200,61,.55)' : '0 0 30px rgba(43,140,255,.35)' }} />
          <Wheel segs={WSEGS} rotation={rot} spinning={spinning} duration={dur} size={310} />
          <AnimatePresence>
            {bonusOpen && (
              <motion.div initial={{ scale: 0.2, opacity: 0, rotate: -90 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} exit={{ scale: 0.2, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 160, damping: 14 }}
                className="absolute inset-0 grid place-items-center bg-night/70 backdrop-blur-sm rounded-full" data-testid="bonus-wheel">
                <Wheel segs={BSEGS} rotation={brot} spinning={bSpin} duration={3.6} size={240} center="⭐" />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div className="h-12 grid place-items-center">
          {note ? (
            <motion.div key={note} initial={{ scale: 0.4 }} animate={{ scale: 1 }} className="font-black text-2xl text-gold">{note}</motion.div>
          ) : <Result last={last} busy={busy} />}
        </div>
        <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
        <motion.button whileTap={{ scale: 0.96 }} disabled={busy || bet > coins} onClick={spin} data-testid="spin" className="h-16 rounded-2xl btn-gold font-black text-2xl disabled:opacity-40">
          {busy ? 'Dreht…' : 'DREHEN'}
        </motion.button>
        <div className="glass rounded-2xl p-3 grid grid-cols-4 gap-2 text-center text-[11px] mb-4">
          <div><div className="text-lg">⭐</div><b>Bonusrad</b><div className="text-muted">2× – 10×</div></div>
          <div><div className="text-lg">🔁</div><b>Nochmal</b><div className="text-muted">gratis</div></div>
          <div><div className="text-lg font-black">½</div><b>Halb</b><div className="text-muted">{pct(0.5)} Felder</div></div>
          <div><div className="text-lg font-black text-gold">3×</div><b>Top</b><div className="text-muted">+ 2× / 1,5×</div></div>
        </div>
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
