import { useState } from 'react'
import { motion } from 'framer-motion'
import { Sheet, TopBar } from '../../components/ui'
import { BetPicker, CoinPill } from '../../components/Coins'
import { useCasino } from './useCasino'
import { fx } from '../../lib/fx'
import { fmt } from '../../lib/levels'

const SYM: Record<string, string> = { cherry: '🍒', lemon: '🍋', bell: '🔔', star: '⭐', bear: '🐻', diamond: '💎', seven: '7' }
const KEYS = Object.keys(SYM)
const PAY: [string, number][] = [['seven', 250], ['diamond', 100], ['bear', 50], ['star', 25], ['bell', 15], ['lemon', 8], ['cherry', 5]]
const H = 92 // Höhe eines Symbols

function Symbol({ s }: { s: string }) {
  return (
    <div className="grid place-items-center" style={{ height: H }}>
      {s === 'seven'
        ? <span className="text-[64px] font-black italic leading-none text-loss drop-shadow-[0_3px_0_#7a0820]">7</span>
        : <span className="text-[56px] leading-none">{SYM[s]}</span>}
    </div>
  )
}

function Reel({ strip, spinKey, delay }: { strip: string[]; spinKey: number; delay: number }) {
  return (
    <div className="relative flex-1 overflow-hidden rounded-2xl bg-gradient-to-b from-[#dfe9f7] via-white to-[#dfe9f7]" style={{ height: H }}>
      <motion.div
        key={spinKey}
        initial={{ y: 0 }}
        animate={{ y: -(strip.length - 1) * H }}
        transition={{ duration: 1.1 + delay, ease: [0.2, 0.9, 0.3, 1.04] }}
      >
        {strip.map((s, i) => <Symbol key={i} s={s} />)}
      </motion.div>
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-b from-black/25 via-transparent to-black/25" />
    </div>
  )
}

const rand = () => KEYS[Math.floor(Math.random() * KEYS.length)]

export function Slots() {
  const { play, busy, last, coins } = useCasino('slots')
  const [bet, setBet] = useState(10)
  const [strips, setStrips] = useState<string[][]>([['seven'], ['seven'], ['seven']])
  const [spinKey, setSpinKey] = useState(0)
  const [lever, setLever] = useState(false)
  const [table, setTable] = useState(false)

  const spin = async () => {
    if (busy || bet > coins) return
    setLever(true); setTimeout(() => setLever(false), 400)
    fx.shake()
    const r = await play(bet, {}, 2100)
    if (!r) return
    const reels = r.reels as string[]
    setStrips(strips.map((st, i) => [st[st.length - 1], ...Array.from({ length: 14 + i * 5 }, rand), reels[i]]))
    setSpinKey((k) => k + 1)
    ;[1100, 1500, 1900].forEach((t) => setTimeout(() => fx.hold(), t))
  }

  const win = last && last.payout > 0
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      <TopBar back="/casino" title="Einarmiger Bandit" right={<CoinPill value={coins} />} />
      <div className="px-4 flex-1 flex flex-col gap-4">
        <div className="relative mt-2">
          {/* Gehäuse */}
          <div className="rounded-[32px] p-3 bg-gradient-to-b from-[#ffd76a] via-[#e0a800] to-[#8a6200] shadow-[0_30px_60px_-20px_rgba(255,200,61,.6)]">
            <div className="rounded-[24px] bg-[#7a0820] p-3 border-4 border-[#3a0410]">
              <div className="text-center font-black italic tracking-widest text-gold text-sm mb-2">★ BERLIN JACKPOT ★</div>
              <div className="flex gap-2 relative" data-testid="reels">
                {strips.map((st, i) => <Reel key={i} strip={st} spinKey={spinKey} delay={i * 0.4} />)}
                <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 bg-loss/60 pointer-events-none" />
              </div>
              <div className="h-10 mt-2 grid place-items-center">
                {last && (
                  <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={`font-black text-xl ${win ? 'text-gold' : 'text-white/60'}`} data-testid="slot-result">
                    {win ? `GEWINN +${fmt(last.payout)}` : 'Leider nix'}
                  </motion.div>
                )}
              </div>
            </div>
          </div>
          {/* Hebel */}
          <button type="button" onClick={spin} aria-label="Hebel ziehen" className="absolute -right-3 top-8 w-6 h-40 origin-bottom">
            <motion.div animate={{ rotate: lever ? 160 : 0 }} transition={{ type: 'spring', stiffness: 300, damping: 15 }} className="w-full h-full origin-bottom flex flex-col items-center">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#ff4d6d] to-[#7a0820] shadow-lg" />
              <div className="w-2 flex-1 bg-gradient-to-r from-[#bbb] to-[#666]" />
            </motion.div>
          </button>
        </div>

        <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
        <motion.button whileTap={{ scale: 0.96 }} disabled={busy || bet > coins} onClick={spin} data-testid="spin" className="h-16 rounded-2xl btn-gold font-black text-2xl disabled:opacity-40">
          {busy ? 'Dreht…' : 'DREHEN'}
        </motion.button>
        <button onClick={() => setTable(true)} className="text-sm text-muted underline underline-offset-4 mb-6">Gewinntabelle</button>
      </div>
      <Sheet open={table} onClose={() => setTable(false)} title="Gewinntabelle">
        <div className="flex flex-col gap-1.5 mb-4">
          {PAY.map(([k, m]) => (
            <div key={k} className="glass rounded-xl px-3 py-1 flex items-center">
              <span className="flex-1 text-2xl tracking-widest">{k === 'seven' ? <b className="text-loss italic">7 7 7</b> : `${SYM[k]} ${SYM[k]} ${SYM[k]}`}</span>
              <span className="font-mono font-black text-gold">{m}×</span>
            </div>
          ))}
          <div className="glass rounded-xl px-3 py-2 flex items-center"><span className="flex-1">Zwei 🍒</span><span className="font-mono font-black text-gold">2×</span></div>
          <div className="glass rounded-xl px-3 py-2 flex items-center"><span className="flex-1">Zwei gleiche (sonst)</span><span className="font-mono font-black text-gold">0,5×</span></div>
        </div>
      </Sheet>
    </div>
  )
}
