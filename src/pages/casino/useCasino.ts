import { useState } from 'react'
import { useAuth } from '../../lib/auth'
import { errText, supabase } from '../../lib/supabase'
import { useToast } from '../../components/ui'
import { fx } from '../../lib/fx'

export interface CasinoResult { bet: number; payout: number; coins: number; [k: string]: unknown }

/** Spielt serverseitig; Coins werden erst nach der Animation (revealAfter ms) angezeigt. */
export function useCasino(game: string) {
  const { profile, patchLocal, holdCoins } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<CasinoResult | null>(null)
  const play = async (bet: number | null, params: Record<string, unknown> = {}, revealAfter: number | ((r: CasinoResult) => number) = 0): Promise<CasinoResult | null> => {
    if (busy) return null
    setBusy(true)
    setLast(null)
    holdCoins(true) // Live-Updates erst nach der Animation zeigen
    const { data, error } = await supabase.rpc('casino_play', { p_game: game, p_bet: bet, p_params: params })
    if (error) { holdCoins(false); toast(errText(error), 'error'); setBusy(false); return null }
    const r = data as CasinoResult
    // Einsatz sofort abziehen, Gewinn nach der Animation
    patchLocal({ coins: r.coins - r.payout })
    setTimeout(() => {
      patchLocal({ coins: r.coins })
      holdCoins(false)
      setLast(r)
      setBusy(false)
      if (r.payout >= r.bet * 5) fx.win()
      else if (r.payout > r.bet) fx.score()
      else if (r.payout === 0) fx.zero()
    }, typeof revealAfter === 'function' ? revealAfter(r) : revealAfter)
    return r
  }
  return { play, busy, last, coins: profile?.coins ?? 0 }
}
