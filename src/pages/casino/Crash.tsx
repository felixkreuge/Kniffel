import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { BetPicker } from '../../components/Coins'
import { BigButton, CasinoPage, fmtX, useCasinoApi } from './common'
import { fx } from '../../lib/fx'

type Phase = 'idle' | 'flying' | 'cashed' | 'crashed'
const AUTO = [null, 1.5, 2, 3, 5, 10] as const

export function Crash() {
  const { coins, call, setCoins } = useCasinoApi()
  const [bet, setBet] = useState(20)
  const [auto, setAuto] = useState<number | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [mult, setMult] = useState(1)
  const [result, setResult] = useState<{ crash?: number; at?: number; payout?: number } | null>(null)
  const [history, setHistory] = useState<number[]>([])
  const [points, setPoints] = useState<[number, number][]>([])
  const sid = useRef<string | null>(null)
  const t0 = useRef(0)
  const raf = useRef(0)
  const poll = useRef<ReturnType<typeof setInterval>>()
  const live = useRef(false)

  const stopAll = () => { live.current = false; cancelAnimationFrame(raf.current); clearInterval(poll.current) }
  useEffect(() => () => stopAll(), [])

  const finish = (r: { status: string; crash?: number; at?: number; payout?: number; coins?: number }) => {
    if (!live.current) return
    stopAll()
    setResult(r)
    if (r.crash) setHistory((h) => [Number(r.crash), ...h].slice(0, 10))
    if (r.status === 'cashed') { setPhase('cashed'); setMult(Number(r.at)); fx.win() }
    else { setPhase('crashed'); if (r.crash) setMult(Number(r.crash)); fx.zero() }
    setCoins(r.coins)
  }

  const start = async () => {
    const r = await call<{ id: string; start: number; serverNow: number; coins: number }>('crash_start', { p_bet: bet, p_auto: auto })
    if (!r) return
    setCoins(r.coins)
    sid.current = r.id
    t0.current = performance.now() - (r.serverNow - r.start) * 1000
    setResult(null); setPoints([]); setMult(1); setPhase('flying'); live.current = true
    fx.shake()
    const tick = () => {
      const t = (performance.now() - t0.current) / 1000
      const m = Math.floor(100 * Math.exp(0.15 * t)) / 100
      setMult(m)
      setPoints((p) => (p.length && t - p[p.length - 1][0] < 0.1 ? p : [...p, [t, m]]))
      if (live.current) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    poll.current = setInterval(async () => {
      const c = await call<{ status: string; crash?: number; at?: number; payout?: number; coins?: number }>('crash_check', { p_id: sid.current, p_cashout: false })
      if (c && c.status !== 'running') finish(c)
    }, 350)
  }
  const cashout = async () => {
    if (phase !== 'flying') return
    const c = await call<{ status: string; crash?: number; at?: number; payout?: number; coins?: number }>('crash_check', { p_id: sid.current, p_cashout: true })
    if (c && c.status !== 'running') finish(c)
  }

  // Kurve
  const W = 320, H = 190
  const maxT = Math.max(6, ...points.map((p) => p[0]))
  const maxM = Math.max(2, mult)
  const px = (t: number) => (t / maxT) * (W - 20) + 10
  const py = (m: number) => H - 12 - ((m - 1) / (maxM - 1)) * (H - 30)
  const d = points.map(([t, m], i) => `${i ? 'L' : 'M'}${px(t).toFixed(1)},${py(m).toFixed(1)}`).join(' ')
  const last = points[points.length - 1]

  return (
    <CasinoPage title="Rakete">
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 h-7">
        {history.map((h, i) => (
          <span key={i} className={`shrink-0 text-xs font-black rounded-full px-2 py-1 ${h >= 2 ? 'bg-win/20 text-win' : 'bg-loss/20 text-loss'}`}>{fmtX(h)}</span>
        ))}
      </div>
      <div className="relative rounded-[28px] overflow-hidden bg-gradient-to-b from-[#0b0221] via-[#140845] to-[#001127] border border-white/10" style={{ height: H + 20 }} data-testid="crash-screen">
        <div className="absolute inset-0 opacity-40" style={{ backgroundImage: 'radial-gradient(1px 1px at 20px 30px,#fff,transparent),radial-gradient(1px 1px at 120px 80px,#fff,transparent),radial-gradient(1.5px 1.5px at 260px 40px,#fff,transparent),radial-gradient(1px 1px at 200px 150px,#fff,transparent)', backgroundSize: '300px 200px' }} />
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 w-full h-full">
          {d && <path d={`${d} L${px(last[0])},${H} L10,${H} Z`} fill={phase === 'crashed' ? 'rgba(255,77,109,.18)' : 'rgba(63,208,255,.15)'} />}
          {d && <path d={d} fill="none" stroke={phase === 'crashed' ? '#ff4d6d' : '#3fd0ff'} strokeWidth="3" strokeLinecap="round" />}
        </svg>
        {last && phase === 'flying' && (
          <div className="absolute text-3xl" style={{ left: `${(px(last[0]) / W) * 100}%`, top: `${(py(last[1]) / H) * 100}%`, transform: 'translate(-50%,-70%) rotate(35deg)' }}>🚀</div>
        )}
        <div className="absolute inset-0 grid place-items-center pointer-events-none">
          <div className="text-center">
            <motion.div key={phase} initial={{ scale: 0.8 }} animate={{ scale: 1 }} data-testid="crash-mult"
              className={`font-mono font-black text-6xl ${phase === 'crashed' ? 'text-loss' : phase === 'cashed' ? 'text-win' : 'text-white'} drop-shadow-[0_0_20px_rgba(63,208,255,.6)]`}>
              {fmtX(mult)}
            </motion.div>
            <div className="text-sm font-black mt-1">
              {phase === 'crashed' ? '💥 EXPLODIERT!' : phase === 'cashed' ? `✅ Ausgestiegen · +${result?.payout?.toLocaleString('de-DE')}` : phase === 'flying' ? `Gewinn jetzt: ${Math.floor(bet * mult).toLocaleString('de-DE')}` : 'Bereit zum Start'}
            </div>
          </div>
        </div>
        <AnimatePresence>
          {phase === 'crashed' && (
            <motion.div initial={{ scale: 0, opacity: 1 }} animate={{ scale: 3, opacity: 0 }} transition={{ duration: 0.8 }}
              className="absolute text-6xl" style={{ left: `${last ? (px(last[0]) / W) * 100 : 50}%`, top: `${last ? (py(last[1]) / H) * 100 : 50}%`, transform: 'translate(-50%,-50%)' }}>💥</motion.div>
          )}
        </AnimatePresence>
      </div>

      {phase === 'flying' ? (
        <BigButton onClick={cashout} kind="blue" testid="cashout">AUSSTEIGEN · {Math.floor(bet * mult).toLocaleString('de-DE')}</BigButton>
      ) : (
        <>
          <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} />
          <div className="glass rounded-2xl p-3">
            <div className="text-sm font-bold text-muted mb-2">Auto-Ausstieg</div>
            <div className="flex gap-1.5">
              {AUTO.map((a) => (
                <button key={String(a)} type="button" onClick={() => setAuto(a)} className={`flex-1 h-10 rounded-xl font-black text-sm ${auto === a ? 'bg-gold text-night' : 'bg-white/10'}`}>
                  {a === null ? 'Aus' : `${String(a).replace('.', ',')}×`}
                </button>
              ))}
            </div>
          </div>
          <BigButton onClick={start} disabled={bet > coins} testid="spin">🚀 STARTEN</BigButton>
        </>
      )}
      <p className="text-[11px] text-muted text-center">Steig aus, bevor die Rakete explodiert. Je länger du wartest, desto höher der Gewinn – und das Risiko.</p>
    </CasinoPage>
  )
}
