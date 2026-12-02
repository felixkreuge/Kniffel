import { ReactNode, useCallback, useState } from 'react'
import { motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { errText, supabase } from '../../lib/supabase'
import { TopBar, useToast } from '../../components/ui'
import { CoinPill } from '../../components/Coins'
import { fx } from '../../lib/fx'

/** Server-Aufrufe fürs Casino mit Fehler-Toast und Coin-Anzeige-Steuerung */
export function useCasinoApi() {
  const { profile, patchLocal, holdCoins } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const call = useCallback(async <T = Record<string, unknown>>(fn: string, args: Record<string, unknown>): Promise<T | null> => {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) { toast(errText(error), 'error'); return null }
    const d = data as Record<string, unknown>
    if (d && typeof d === 'object' && Number(d.jackpot) > 0) { fx.win(); toast(`🏆 JACKPOT! +${Number(d.jackpot).toLocaleString('de-DE')} Coins`, 'good') }
    return data as T
  }, [toast])
  const setCoins = useCallback((n: unknown) => { if (typeof n === 'number') patchLocal({ coins: n }) }, [patchLocal])
  return { coins: profile?.coins ?? 0, call, setCoins, holdCoins, busy, setBusy, toast, me: profile! }
}

export function CasinoPage({ title, children }: { title: string; children: ReactNode }) {
  const { profile } = useAuth()
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col pb-safe">
      <TopBar back="/casino" title={title} right={<CoinPill value={profile!.coins} />} />
      <div className="px-4 flex flex-col gap-3 pb-6">{children}</div>
    </div>
  )
}

export function BigButton({ children, onClick, disabled, testid, kind = 'gold' }: { children: ReactNode; onClick: () => void; disabled?: boolean; testid?: string; kind?: 'gold' | 'blue' | 'red' }) {
  const cls = kind === 'gold' ? 'btn-gold' : kind === 'blue' ? 'btn-primary' : 'bg-loss text-white'
  return (
    <motion.button whileTap={{ scale: 0.96 }} disabled={disabled} onClick={onClick} data-testid={testid}
      className={`h-16 rounded-2xl ${cls} font-black text-xl disabled:opacity-40 w-full`}>{children}</motion.button>
  )
}

export function Outcome({ payout, bet, show }: { payout: number | null; bet: number; show: boolean }) {
  return (
    <div className="h-10 grid place-items-center" data-testid="game-result">
      {show && payout !== null && (
        <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
          className={`font-black text-2xl ${payout > bet ? 'text-gold' : payout > 0 ? 'text-cyan' : 'text-white/60'}`}>
          {payout > 0 ? `+${payout.toLocaleString('de-DE')} Coins` : 'Leider verloren'}
        </motion.div>
      )}
    </div>
  )
}

const SUITS = ['♠', '♥', '♦', '♣']
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K']
/** Spielkarte. c = 0..51 (Rang = c%13, Farbe = c/13) */
export function PlayingCard({ c, hidden, small }: { c?: number; hidden?: boolean; small?: boolean }) {
  const w = small ? 46 : 64
  const h = small ? 66 : 92
  if (hidden || c === undefined) {
    return (
      <motion.div initial={{ rotateY: 90 }} animate={{ rotateY: 0 }} className="rounded-xl border-2 border-white/80 shadow-lg grid place-items-center"
        style={{ width: w, height: h, background: 'repeating-linear-gradient(45deg,#005ca9 0 6px,#0a6fd1 6px 12px)' }}>
        <span className="text-white/80 font-black text-xs">BLN</span>
      </motion.div>
    )
  }
  const suit = Math.floor(c / 13) % 4
  const red = suit === 1 || suit === 2
  return (
    <motion.div initial={{ rotateY: 90, y: -20 }} animate={{ rotateY: 0, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      className={`rounded-xl bg-white shadow-lg relative ${red ? 'text-[#d62839]' : 'text-[#0b1a2e]'}`} style={{ width: w, height: h }}>
      <div className={`absolute top-1 left-1.5 font-black leading-none ${small ? 'text-sm' : 'text-lg'}`}>{RANKS[c % 13]}</div>
      <div className={`absolute inset-0 grid place-items-center ${small ? 'text-2xl' : 'text-4xl'}`}>{SUITS[suit]}</div>
      <div className={`absolute bottom-1 right-1.5 font-black leading-none rotate-180 ${small ? 'text-sm' : 'text-lg'}`}>{RANKS[c % 13]}</div>
    </motion.div>
  )
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const fmtX = (m: number) => `${m.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`
