import { useState } from 'react'
import { motion } from 'framer-motion'
import { BetPicker } from '../../components/Coins'
import { BigButton, CasinoPage, Outcome, sleep, useCasinoApi } from './common'
import { fx } from '../../lib/fx'

// Spiegel von plinko_play()
const TABLES: Record<string, number[]> = {
  low: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
  mid: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
  high: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
}
const ROWS = 12
const W = 330
const SP = W / (ROWS + 2) // Stiftabstand
const H = SP * (ROWS + 1.5)
const color = (m: number) => (m >= 10 ? '#ff4d6d' : m >= 2 ? '#ff8a00' : m >= 1 ? '#ffc83d' : '#3a4a6a')

export function Plinko() {
  const { coins, call, setCoins, holdCoins } = useCasinoApi()
  const [bet, setBet] = useState(10)
  const [risk, setRisk] = useState<'low' | 'mid' | 'high'>('mid')
  const [ball, setBall] = useState<{ xs: number[]; ys: number[]; key: number } | null>(null)
  const [hit, setHit] = useState<number | null>(null)
  const [res, setRes] = useState<{ payout: number; bet: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const table = TABLES[risk]

  const drop = async () => {
    setBusy(true); setRes(null); setHit(null)
    holdCoins(true)
    const r = await call<{ path: number[]; slot: number; payout: number; bet: number; coins: number }>('plinko_play', { p_bet: bet, p_risk: risk })
    if (!r) { holdCoins(false); setBusy(false); return }
    setCoins(r.coins - r.payout)
    // Weg der Kugel: pro Reihe halber Stiftabstand nach links/rechts
    const xs = [W / 2]; const ys = [SP * 0.3]
    let x = W / 2
    r.path.forEach((b, i) => { x += (b ? 1 : -1) * SP / 2; xs.push(x); ys.push(SP * (i + 1.2)) })
    xs.push(x); ys.push(H - SP * 0.4)
    setBall({ xs, ys, key: Date.now() })
    for (let i = 0; i < ROWS; i++) setTimeout(() => fx.tick(), 120 + i * 140)
    await sleep(ROWS * 140 + 400)
    setHit(r.slot)
    setCoins(r.coins); holdCoins(false)
    setRes({ payout: r.payout, bet: r.bet })
    if (r.payout > r.bet * 3) fx.win(); else if (r.payout >= r.bet) fx.score(); else fx.zero()
    setBusy(false)
  }

  return (
    <CasinoPage title="Plinko">
      <div className="relative mx-auto rounded-[28px] bg-gradient-to-b from-[#140845] to-[#001127] border border-white/10" style={{ width: W, height: H + 40 }} data-testid="plinko-board">
        <svg width={W} height={H} className="absolute top-0 left-0">
          {Array.from({ length: ROWS }, (_, r) =>
            Array.from({ length: r + 3 }, (_, i) => (
              <circle key={`${r}-${i}`} cx={W / 2 + (i - (r + 2) / 2) * SP} cy={SP * (r + 1.2)} r={3.2} fill="#fff" opacity={0.8} />
            )),
          )}
        </svg>
        {ball && (
          <motion.div key={ball.key} className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-gradient-to-br from-white to-gold shadow-[0_0_12px_#ffc83d]"
            initial={{ left: ball.xs[0], top: ball.ys[0] }}
            animate={{ left: ball.xs, top: ball.ys }}
            transition={{ duration: (ROWS * 140 + 300) / 1000, ease: 'linear' }} />
        )}
        <div className="absolute left-0 right-0 flex justify-center gap-[2px]" style={{ top: H - 6 }}>
          {table.map((m, i) => (
            <motion.div key={i} animate={hit === i ? { y: [0, 8, 0], scale: [1, 1.15, 1] } : {}} transition={{ duration: 0.5 }}
              className="rounded-md text-[9px] font-black text-night grid place-items-center"
              style={{ width: SP - 2, height: 26, background: color(m), boxShadow: hit === i ? `0 0 16px ${color(m)}` : undefined }}>
              {m}×
            </motion.div>
          ))}
        </div>
      </div>
      <Outcome payout={res?.payout ?? null} bet={res?.bet ?? bet} show={!!res && !busy} />
      <div className="glass rounded-2xl p-1 flex">
        {(['low', 'mid', 'high'] as const).map((r) => (
          <button key={r} type="button" disabled={busy} onClick={() => setRisk(r)} data-testid={`risk-${r}`}
            className={`flex-1 py-2.5 rounded-xl font-black text-sm ${risk === r ? 'bg-white text-navy' : 'text-muted'}`}>
            {r === 'low' ? 'Niedrig' : r === 'mid' ? 'Mittel' : 'Hoch'}
          </button>
        ))}
      </div>
      <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
      <BigButton onClick={drop} disabled={busy || bet > coins} testid="spin">⚪ KUGEL WERFEN</BigButton>
    </CasinoPage>
  )
}
