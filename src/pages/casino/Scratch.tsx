import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { BigButton, CasinoPage, Outcome, useCasinoApi } from './common'
import { fx } from '../../lib/fx'

const SYM: Record<string, { e: string; m: number }> = {
  clover: { e: '🍀', m: 1 }, bear: { e: '🐻', m: 2 }, ball: { e: '⚽', m: 5 }, crown: { e: '👑', m: 10 }, diamond: { e: '💎', m: 25 }, trophy: { e: '🏆', m: 100 },
}
const PRICES = [10, 50, 200]
const SIZE = 300

export function Scratch() {
  const { coins, call, setCoins, holdCoins } = useCasinoApi()
  const [price, setPrice] = useState(10)
  const [t, setT] = useState<{ grid: string[]; win: string | null; payout: number; coins: number; bet: number } | null>(null)
  const [revealed, setRevealed] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const lastCheck = useRef(0)

  // Rubbelschicht zeichnen
  useEffect(() => {
    if (!t || revealed) return
    const c = canvas.current!; const ctx = c.getContext('2d')!
    c.width = SIZE * 2; c.height = SIZE * 2
    ctx.scale(2, 2)
    const g = ctx.createLinearGradient(0, 0, SIZE, SIZE)
    g.addColorStop(0, '#c0c8d4'); g.addColorStop(0.5, '#eef2f7'); g.addColorStop(1, '#9aa5b5')
    ctx.fillStyle = g; ctx.fillRect(0, 0, SIZE, SIZE)
    ctx.fillStyle = '#7d8794'; ctx.font = '900 22px Outfit'; ctx.textAlign = 'center'
    ctx.fillText('HIER RUBBELN', SIZE / 2, SIZE / 2 + 8)
    ctx.globalCompositeOperation = 'destination-out'
  }, [t, revealed])

  const finish = () => {
    if (!t || revealed) return
    setRevealed(true)
    setCoins(t.coins); holdCoins(false)
    if (t.payout > t.bet) fx.win(); else if (t.payout > 0) fx.score(); else fx.zero()
  }
  const rub = (e: React.PointerEvent) => {
    if (!drawing.current || !t || revealed) return
    const c = canvas.current!; const r = c.getBoundingClientRect(); const ctx = c.getContext('2d')!
    const x = ((e.clientX - r.left) / r.width) * SIZE; const y = ((e.clientY - r.top) / r.height) * SIZE
    ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.fill()
    if (Date.now() - lastCheck.current > 250) {
      lastCheck.current = Date.now(); fx.tick()
      const px = ctx.getImageData(0, 0, c.width, c.height).data
      let clear = 0
      for (let i = 3; i < px.length; i += 64) if (px[i] === 0) clear++
      if (clear / (px.length / 64) > 0.55) finish()
    }
  }

  const buy = async () => {
    holdCoins(true)
    const r = await call<{ grid: string[]; win: string | null; payout: number; coins: number; bet: number }>('scratch_play', { p_price: price })
    if (!r) { holdCoins(false); return }
    setCoins(r.coins - r.payout)
    setRevealed(false); setT(r)
  }

  return (
    <CasinoPage title="Rubbellose">
      <div className="relative mx-auto rounded-[24px] p-3 bg-gradient-to-br from-hertha-light via-hertha to-navy shadow-2xl" style={{ width: SIZE + 24 }}>
        <div className="text-center font-black italic text-white mb-2 tracking-wide">★ BERLINER GLÜCKSLOS ★</div>
        <div className="relative rounded-2xl overflow-hidden bg-white" style={{ width: SIZE, height: SIZE }} data-testid="scratch-card">
          <div className="grid grid-cols-3 h-full">
            {(t?.grid ?? Array(9).fill('clover')).map((s, i) => (
              <motion.div key={i} animate={revealed && t?.win === s ? { scale: [1, 1.25, 1] } : {}} transition={{ repeat: revealed && t?.win === s ? Infinity : 0, duration: 0.9 }}
                className={`grid place-items-center text-5xl border border-[#e6ecf3] ${revealed && t?.win === s ? 'bg-gold/40' : ''}`}>
                {t ? SYM[s].e : ''}
              </motion.div>
            ))}
          </div>
          {t && !revealed && (
            <canvas ref={canvas} className="absolute inset-0 w-full h-full touch-none cursor-pointer"
              onPointerDown={(e) => { drawing.current = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); rub(e) }}
              onPointerMove={rub} onPointerUp={() => { drawing.current = false }} />
          )}
        </div>
        <div className="text-center text-[11px] text-white/80 mt-2 font-semibold">3 gleiche Symbole = Gewinn</div>
      </div>
      <Outcome payout={t && revealed ? t.payout : null} bet={t?.bet ?? price} show={!!t && revealed} />
      {t && !revealed ? (
        <BigButton onClick={finish} kind="blue" testid="reveal">Alles aufdecken</BigButton>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {PRICES.map((p) => (
              <button key={p} type="button" onClick={() => setPrice(p)} data-testid={`ticket-${p}`}
                className={`h-16 rounded-2xl font-black flex flex-col items-center justify-center ${price === p ? 'bg-gold text-night' : 'glass'}`}>
                {p} Coins<span className="text-[10px] opacity-70">bis {(p * 100).toLocaleString('de-DE')}</span>
              </button>
            ))}
          </div>
          <BigButton onClick={buy} disabled={price > coins} testid="spin">🎟️ LOS KAUFEN</BigButton>
        </>
      )}
      <div className="glass rounded-2xl p-3 grid grid-cols-6 gap-1 text-center">
        {Object.values(SYM).map((s) => <div key={s.e}><div className="text-2xl">{s.e}</div><div className="text-[11px] font-black text-gold">{s.m}×</div></div>)}
      </div>
    </CasinoPage>
  )
}
