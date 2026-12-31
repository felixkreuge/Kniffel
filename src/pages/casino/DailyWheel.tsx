import { useState } from 'react'
import { motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { errText, supabase } from '../../lib/supabase'
import { Sheet, useToast } from '../../components/ui'
import { SpinHint, Wheel, WheelSeg, nextRotation } from '../../components/Wheel'
import { fx } from '../../lib/fx'

// Reihenfolge = claim_daily() im SQL
const PRIZES = [50, 100, 75, 250, 50, 150, 100, 500]
const SEGS: WheelSeg[] = PRIZES.map((p, i) => ({
  label: String(p),
  color: p === 500 ? '#ffc83d' : i % 2 ? '#ffffff' : '#005ca9',
  text: p === 500 ? '#3a2600' : i % 2 ? '#005ca9' : '#fff',
}))

export const berlinToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())

export function DailyWheelCard() {
  const { profile, patchLocal, holdCoins } = useAuth()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [rot, setRot] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [won, setWon] = useState<number | null>(null)
  const available = profile!.last_daily !== berlinToday()

  const spin = async () => {
    if (spinning) return
    setSpinning(true); setWon(null); fx.shake()
    holdCoins(true)
    const { data, error } = await supabase.rpc('claim_daily')
    if (error) { holdCoins(false); toast(errText(error), 'error'); setSpinning(false); return }
    setRot((r) => nextRotation(r, data.segment, PRIZES.length))
    setTimeout(() => {
      setWon(data.amount)
      patchLocal({ coins: data.coins, last_daily: berlinToday() })
      holdCoins(false)
      if (data.amount >= 250) fx.win(); else fx.score()
      if (data.levelUp) toast(`Level ${data.levelUp} erreicht! 🎉`, 'good')
      setSpinning(false)
    }, 4300)
  }

  return (
    <>
      <motion.button
        whileTap={{ scale: 0.97 }}
        onClick={() => setOpen(true)}
        data-testid="daily-card"
        className={`relative overflow-hidden rounded-3xl p-4 flex items-center gap-4 text-left ${available ? 'bg-gradient-to-r from-gold/90 to-[#ff8a00] text-night shadow-[0_10px_40px_-10px_rgba(255,200,61,.8)]' : 'glass'}`}
      >
        <motion.span animate={available ? { rotate: [0, 20, -20, 0] } : {}} transition={{ repeat: Infinity, duration: 2.2 }} className="text-4xl">🎡</motion.span>
        <span className="flex-1">
          <span className="block font-black text-lg leading-tight">Tägliches Glücksrad</span>
          <span className={`block text-xs font-semibold ${available ? 'text-night/70' : 'text-muted'}`}>{available ? 'Gratis drehen – bis zu 500 Coins!' : 'Morgen wieder – schon gedreht ✓'}</span>
        </span>
        {available && <span className="w-3 h-3 rounded-full bg-loss animate-ping" />}
      </motion.button>
      <Sheet open={open} onClose={() => !spinning && setOpen(false)} title="Tägliches Glücksrad">
        <div className="py-2">
          <Wheel segs={SEGS} rotation={rot} spinning={spinning} size={290} onSpin={available && won === null && !spinning ? spin : undefined} />
        </div>
        <div className="h-12 grid place-items-center">
          {available && won === null && !spinning && <SpinHint />}
          {won !== null && <motion.div initial={{ scale: 0.4 }} animate={{ scale: 1 }} className="text-3xl font-black text-gold" data-testid="daily-won">+{won} Coins!</motion.div>}
        </div>
        <motion.button
          whileTap={{ scale: 0.97 }}
          disabled={spinning || (!available && won === null) || won !== null}
          onClick={spin}
          data-testid="daily-spin"
          className="w-full h-14 rounded-2xl btn-gold font-black text-lg disabled:opacity-40 mb-2"
        >
          {spinning ? 'Dreht…' : available && won === null ? 'Gratis drehen' : 'Morgen wieder'}
        </motion.button>
      </Sheet>
    </>
  )
}
