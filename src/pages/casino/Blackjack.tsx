import { useState } from 'react'
import { motion } from 'framer-motion'
import { BetPicker } from '../../components/Coins'
import { BigButton, CasinoPage, Outcome, PlayingCard, useCasinoApi } from './common'
import { fx } from '../../lib/fx'

interface Hand { cards: number[]; bet: number; done: boolean; doubled: boolean; value: number }
interface BView { id: string; status: string; active: number; hands: Hand[]; dealer: number[]; dealerValue: number; result?: string[]; payout?: number; stake?: number; coins?: number }
const RES: Record<string, { t: string; c: string }> = {
  blackjack: { t: 'BLACKJACK!', c: 'text-gold' }, win: { t: 'Gewonnen', c: 'text-win' }, push: { t: 'Unentschieden', c: 'text-cyan' },
  lose: { t: 'Verloren', c: 'text-loss' }, bust: { t: 'Überkauft', c: 'text-loss' },
}
const rankVal = (c: number) => Math.min(10, (c % 13) + 1)

export function Blackjack() {
  const { coins, call, setCoins } = useCasinoApi()
  const [bet, setBet] = useState(20)
  const [v, setV] = useState<BView | null>(null)
  const [busy, setBusy] = useState(false)
  const open = v?.status === 'open'
  const hand = open ? v!.hands[v!.active] : null

  const apply = (r: BView | null) => {
    if (!r) return
    setV(r)
    if (r.status === 'done') {
      setCoins(r.coins)
      if ((r.payout ?? 0) > (r.stake ?? 0)) fx.win(); else if ((r.payout ?? 0) === (r.stake ?? 0)) fx.score(); else fx.zero()
    } else fx.hold()
  }
  const start = async () => { setBusy(true); const r = await call<BView>('bj_start', { p_bet: bet }); setBusy(false); if (r?.coins !== undefined) setCoins(r.coins); apply(r) }
  const act = async (a: string) => { setBusy(true); const r = await call<BView>('bj_action', { p_id: v!.id, p_action: a }); setBusy(false); apply(r) }

  const canDouble = hand && hand.cards.length === 2 && coins >= hand.bet
  const canSplit = hand && v!.hands.length === 1 && hand.cards.length === 2 && rankVal(hand.cards[0]) === rankVal(hand.cards[1]) && coins >= hand.bet

  return (
    <CasinoPage title="Blackjack">
      <div className="rounded-[28px] p-4 bg-[radial-gradient(ellipse_at_50%_0%,#0a8f45,#063d1e_70%)] border-4 border-[#5a3a00] shadow-[inset_0_0_40px_rgba(0,0,0,.5)] flex flex-col gap-4 min-h-[340px]" data-testid="bj-table">
        <div>
          <div className="text-xs font-black text-white/70 mb-1">BANK {v ? `· ${v.dealerValue}` : ''}</div>
          <div className="flex gap-1.5 flex-wrap min-h-[92px]">
            {v ? <>
              {v.dealer.map((c, i) => <PlayingCard key={i} c={c} />)}
              {open && <PlayingCard hidden />}
            </> : null}
          </div>
        </div>
        <div className="text-center text-[11px] font-bold text-gold/80 tracking-widest">BLACKJACK ZAHLT 3:2 · BANK STEHT AUF 17</div>
        <div className="flex gap-3 flex-wrap">
          {(v?.hands ?? []).map((h, i) => (
            <div key={i} className={`rounded-2xl p-2 ${open && v!.active === i && v!.hands.length > 1 ? 'ring-2 ring-gold bg-black/20' : ''}`}>
              <div className="text-xs font-black text-white/80 mb-1">
                {v!.hands.length > 1 ? `Hand ${i + 1} · ` : 'DU · '}{h.value}{h.doubled ? ' · ×2' : ''}
                {v!.result && <span className={`ml-1 ${RES[v!.result[i]]?.c}`}>{RES[v!.result[i]]?.t}</span>}
              </div>
              <div className="flex -space-x-6">{h.cards.map((c, j) => <PlayingCard key={j} c={c} />)}</div>
            </div>
          ))}
        </div>
      </div>
      <Outcome payout={v && !open ? v.payout ?? null : null} bet={v?.stake ?? bet} show={!!v && !open} />
      {open ? (
        <div className="grid grid-cols-2 gap-2">
          <motion.button whileTap={{ scale: 0.95 }} disabled={busy} onClick={() => act('hit')} data-testid="bj-hit" className="h-16 rounded-2xl btn-primary font-black text-lg">Ziehen</motion.button>
          <motion.button whileTap={{ scale: 0.95 }} disabled={busy} onClick={() => act('stand')} data-testid="bj-stand" className="h-16 rounded-2xl btn-gold font-black text-lg">Stehen</motion.button>
          <motion.button whileTap={{ scale: 0.95 }} disabled={busy || !canDouble} onClick={() => act('double')} className="h-12 rounded-2xl bg-white/10 font-black disabled:opacity-30">Verdoppeln</motion.button>
          <motion.button whileTap={{ scale: 0.95 }} disabled={busy || !canSplit} onClick={() => act('split')} className="h-12 rounded-2xl bg-white/10 font-black disabled:opacity-30">Teilen</motion.button>
        </div>
      ) : (
        <>
          <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
          <BigButton onClick={start} disabled={busy || bet > coins} testid="spin">🃏 AUSTEILEN</BigButton>
        </>
      )}
    </CasinoPage>
  )
}
