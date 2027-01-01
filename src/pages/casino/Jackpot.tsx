import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useToast } from '../../components/ui'
import { CoinCount, CoinIcon } from '../../components/Coins'
import { onLive } from '../../lib/live'
import { fx } from '../../lib/fx'

/** Live-Topf in der Casino-Lobby */
export function JackpotBar() {
  const [pot, setPot] = useState<number | null>(null)
  const [last, setLast] = useState<{ name: string; amount: number } | null>(null)
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from('casino_jackpot').select('pot').eq('id', 1).maybeSingle()
      if (data) setPot((data as { pot: number }).pot)
      const { data: w } = await supabase.from('jackpot_wins').select('amount, profiles(display_name)').order('id', { ascending: false }).limit(1).maybeSingle()
      const ww = w as { amount: number; profiles: { display_name: string } } | null
      if (ww) setLast({ name: ww.profiles.display_name, amount: ww.amount })
    }
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, 15_000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="relative overflow-hidden rounded-3xl p-4 bg-gradient-to-r from-[#3a2600] via-[#8a6200] to-[#3a2600] border-2 border-gold shadow-[0_0_40px_-10px_rgba(255,200,61,.8)]" data-testid="jackpot">
      <motion.div className="absolute inset-0 opacity-30" animate={{ x: ['-100%', '100%'] }} transition={{ repeat: Infinity, duration: 3, ease: 'linear' }}
        style={{ background: 'linear-gradient(90deg,transparent,rgba(255,255,255,.6),transparent)' }} />
      <div className="relative flex items-center gap-3">
        <span className="text-4xl">🏆</span>
        <div className="flex-1">
          <div className="text-[11px] font-black tracking-[.25em] text-gold">JACKPOT-TOPF</div>
          <div className="flex items-center gap-1.5 text-3xl text-white"><CoinIcon size={26} />{pot !== null ? <CoinCount value={pot} /> : '…'}</div>
          <div className="text-[10px] text-white/70">Eure Verluste füllen den Topf bis höchstens 5.000 – jeder Einsatz kann ihn knacken, einmal am Tag pro Person{last ? ` · zuletzt: ${last.name} (${last.amount.toLocaleString('de-DE')})` : ''}</div>
        </div>
      </div>
    </div>
  )
}

/** Global: Wenn irgendwer den Jackpot knackt, sehen es alle */
export function JackpotWatcher() {
  const { profile } = useAuth()
  const toast = useToast()
  const [big, setBig] = useState<number | null>(null)
  const uid = profile?.id
  useEffect(() => {
    if (!uid) return
    return onLive((e) => {
      if (e?.table !== 'jackpot_wins') return
      const w = e.row as { user_id: string; amount: number; name: string }
      if (w.user_id === uid) { setBig(w.amount); fx.win(); setTimeout(() => setBig(null), 4500) }
      else toast(`🏆 ${w.name ?? 'Jemand'} hat den Jackpot geknackt: ${w.amount.toLocaleString('de-DE')} Coins!`, 'good')
    })
  }, [uid, toast])
  return (
    <AnimatePresence>
      {big !== null && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[70] grid place-items-center bg-night/80 pointer-events-none">
          <motion.div initial={{ scale: 0.2, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 150, damping: 10 }} className="text-center">
            <div className="text-8xl">🏆</div>
            <div className="text-5xl font-black italic text-gold text-glow">JACKPOT!</div>
            <div className="text-3xl font-black text-white mt-2">+{big.toLocaleString('de-DE')} Coins</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
