import { useState } from 'react'
import { motion } from 'framer-motion'
import { BetPicker } from '../../components/Coins'
import { BigButton, CasinoPage, Outcome, fmtX, useCasinoApi } from './common'
import { fx } from '../../lib/fx'

interface MView { id: string; bet: number; mines: number; picks: number[]; mult: number; next: number; status: string; minePos?: number[]; boom?: number; payout?: number; coins?: number }
const COUNTS = [1, 3, 5, 10, 24]

export function Mines() {
  const { coins, call, setCoins } = useCasinoApi()
  const [bet, setBet] = useState(20)
  const [count, setCount] = useState(3)
  const [v, setV] = useState<MView | null>(null)
  const [busy, setBusy] = useState(false)
  const open = v?.status === 'open'

  const start = async () => {
    setBusy(true)
    const r = await call<MView>('mines_start', { p_bet: bet, p_mines: count })
    setBusy(false)
    if (r) { setV(r); setCoins(r.coins); fx.shake() }
  }
  const pick = async (c: number) => {
    if (!open || busy || v!.picks.includes(c)) return
    setBusy(true)
    const r = await call<MView>('mines_reveal', { p_id: v!.id, p_cell: c })
    setBusy(false)
    if (!r) return
    setV(r)
    if (r.boom !== undefined) { fx.zero(); setCoins(r.coins) } else if (r.status !== 'open') { fx.win(); setCoins(r.coins) } else fx.score()
  }
  const cashout = async () => {
    setBusy(true)
    const r = await call<MView>('mines_cashout', { p_id: v!.id })
    setBusy(false)
    if (r) { setV(r); setCoins(r.coins); fx.win() }
  }

  return (
    <CasinoPage title="Minenfeld">
      <div className="flex justify-between items-center glass rounded-2xl px-4 py-2">
        <div><div className="text-[11px] text-muted font-bold">Aktuell</div><div className="font-mono font-black text-xl text-gold" data-testid="mines-mult">{fmtX(open || v?.status === 'cashed' ? v!.mult : 1)}</div></div>
        <div className="text-right"><div className="text-[11px] text-muted font-bold">Nächstes Feld</div><div className="font-mono font-black text-xl">{v && open ? fmtX(v.next) : '–'}</div></div>
      </div>
      <div className="grid grid-cols-5 gap-2 glass rounded-3xl p-3" data-testid="mines-grid">
        {Array.from({ length: 25 }, (_, i) => {
          const safe = v?.picks.includes(i)
          const mine = v?.minePos?.includes(i)
          const boom = v?.boom === i
          return (
            <motion.button key={i} type="button" whileTap={open ? { scale: 0.9 } : undefined} onClick={() => pick(i)} disabled={!open || busy || safe}
              data-testid={`cell-${i}`}
              animate={safe || mine ? { rotateY: 0 } : {}}
              className={`aspect-square rounded-xl grid place-items-center text-2xl font-black transition-colors
                ${boom ? 'bg-loss' : safe ? 'bg-win/80' : mine ? 'bg-loss/30' : open ? 'bg-hertha-light/40 active:bg-hertha-light/70' : 'bg-white/8'}`}>
              {boom ? '💥' : safe ? '💎' : mine ? '💣' : ''}
            </motion.button>
          )
        })}
      </div>
      <Outcome payout={v && v.status !== 'open' ? v.payout ?? null : null} bet={v?.bet ?? bet} show={!!v && v.status !== 'open'} />
      {open ? (
        <BigButton onClick={cashout} disabled={busy || v!.picks.length === 0} kind="blue" testid="cashout">
          {v!.picks.length === 0 ? 'Deck ein Feld auf' : `EINSACKEN · ${Math.floor(v!.bet * v!.mult).toLocaleString('de-DE')}`}
        </BigButton>
      ) : (
        <>
          <div className="glass rounded-2xl p-3">
            <div className="text-sm font-bold text-muted mb-2">Minen</div>
            <div className="flex gap-1.5">
              {COUNTS.map((c) => (
                <button key={c} type="button" onClick={() => setCount(c)} className={`flex-1 h-10 rounded-xl font-black ${count === c ? 'bg-gold text-night' : 'bg-white/10'}`}>{c}</button>
              ))}
            </div>
          </div>
          <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} />
          <BigButton onClick={start} disabled={busy || bet > coins} testid="spin">💣 NEUES FELD</BigButton>
        </>
      )}
      <p className="text-[11px] text-muted text-center">Jedes sichere Feld erhöht deinen Gewinn. Mehr Minen = schneller reich – oder schneller weg.</p>
    </CasinoPage>
  )
}
