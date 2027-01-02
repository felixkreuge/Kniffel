import { useState } from 'react'
import { BetPicker } from '../../components/Coins'
import { Die } from '../../components/Die'
import { BigButton, CasinoPage, Outcome, sleep, useCasinoApi } from './common'
import { resolveDice, DICE_PRESETS } from '../../lib/cosmetics'
import { fx } from '../../lib/fx'

interface Rank { name: string; cat: number }
const HOUSE = { preset: 'carbon', ...DICE_PRESETS.carbon.style }

export function DicePoker() {
  const { coins, call, setCoins, holdCoins, me } = useCasinoApi()
  const style = resolveDice(me.dice)
  const [bet, setBet] = useState(20)
  const [id, setId] = useState<string | null>(null)
  const [dice, setDice] = useState([6, 5, 4, 3, 2])
  const [rank, setRank] = useState<Rank | null>(null)
  const [held, setHeld] = useState([false, false, false, false, false])
  const [dealer, setDealer] = useState<{ dice: number[]; rank: Rank; held?: boolean[] } | null>(null)
  const [res, setRes] = useState<{ result: string; payout: number } | null>(null)
  const [rk, setRk] = useState(0)
  const [dk, setDk] = useState(0)
  const [busy, setBusy] = useState(false)

  const start = async () => {
    setBusy(true); setRes(null); setDealer(null); setHeld([false, false, false, false, false])
    const r = await call<{ id: string; dice: number[]; rank: Rank; coins: number }>('dp_start', { p_bet: bet })
    setBusy(false)
    if (!r) return
    setCoins(r.coins); setId(r.id); setDice(r.dice); setRank(r.rank); setRk((k) => k + 1); fx.roll()
  }
  const finish = async (reroll: boolean) => {
    setBusy(true)
    holdCoins(true)
    const r = await call<{ dice: number[]; rank: Rank; dealer: { first: number[]; held?: boolean[]; dice: number[]; rank: Rank }; result: string; payout: number; coins: number }>(
      'dp_finish', { p_id: id, p_held: reroll ? held : null })
    if (!r) { holdCoins(false); setBusy(false); return }
    if (reroll) { setDice(r.dice); setRk((k) => k + 1); fx.roll(); await sleep(1000) }
    setRank(r.rank)
    setDealer({ dice: r.dealer.first, rank: { name: '…', cat: -1 } }); setDk((k) => k + 1); fx.roll()
    await sleep(1100)
    if (r.dealer.held ? !r.dealer.held.every(Boolean) : JSON.stringify(r.dealer.first) !== JSON.stringify(r.dealer.dice)) {
      // erst zeigen, was die Bank behält, dann rollt nur der Rest
      setDealer({ dice: r.dealer.first, held: r.dealer.held, rank: { name: '…', cat: -1 } }); await sleep(500)
      setDealer({ dice: r.dealer.dice, held: r.dealer.held, rank: r.dealer.rank }); setDk((k) => k + 1); fx.roll(); await sleep(1100) }
    setDealer({ dice: r.dealer.dice, held: r.dealer.held, rank: r.dealer.rank })
    setRes({ result: r.result, payout: r.payout }); setId(null)
    setCoins(r.coins); holdCoins(false)
    if (r.result === 'win') fx.win(); else if (r.result === 'push') fx.score(); else fx.zero()
    setBusy(false)
  }

  return (
    <CasinoPage title="Würfelpoker">
      <div className="glass rounded-[28px] p-4 flex flex-col gap-3 bg-[radial-gradient(circle_at_50%_0%,rgba(91,43,214,.35),transparent_70%)]">
        <div>
          <div className="text-xs font-black text-muted mb-1">BANK {dealer ? `· ${dealer.rank.name}` : ''}</div>
          <div className="flex justify-between" data-testid="dp-dealer">
            {(dealer?.dice ?? [1, 1, 1, 1, 1]).map((d, i) => <div key={i} className={`transition-transform ${dealer ? '' : 'opacity-25'} ${dealer?.held?.[i] ? 'translate-y-1.5' : ''}`}><Die value={d} style={HOUSE} size={52} rollKey={dk} held={!!dealer?.held?.[i]} /></div>)}
          </div>
        </div>
        <div className="h-px bg-white/10" />
        <div>
          <div className="text-xs font-black text-muted mb-1">DU {rank ? `· ${rank.name}` : ''}{id && ' · Würfel antippen = halten'}</div>
          <div className="flex justify-between" data-testid="dp-player">
            {dice.map((d, i) => (
              <div key={i} className={`relative transition-transform ${held[i] ? '-translate-y-2' : ''}`}>
                <Die value={d} style={style} size={52} rollKey={rk} held={held[i]} onClick={() => { if (id && !busy) { setHeld(held.map((h, j) => (j === i ? !h : h))); fx.hold() } }} />
                {held[i] && <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 text-[8px] font-black bg-white text-hertha rounded-full px-1">HALTEN</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="h-8 grid place-items-center font-black text-xl">
        {res && <span className={res.result === 'win' ? 'text-gold' : res.result === 'push' ? 'text-cyan' : 'text-white/60'}>
          {res.result === 'win' ? `Gewonnen! +${res.payout}` : res.result === 'push' ? 'Unentschieden – Einsatz zurück' : 'Die Bank gewinnt'}
        </span>}
      </div>
      {id ? (
        <div className="grid grid-cols-2 gap-2">
          <BigButton onClick={() => finish(true)} disabled={busy || held.every(Boolean)} kind="blue" testid="dp-reroll">🎲 Nachwürfeln</BigButton>
          <BigButton onClick={() => finish(false)} disabled={busy} testid="dp-stand">✋ Stehen</BigButton>
        </div>
      ) : (
        <>
          <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
          <BigButton onClick={start} disabled={busy || bet > coins} testid="spin">🎲 WÜRFELN</BigButton>
        </>
      )}
      <Outcome payout={null} bet={bet} show={false} />
      <p className="text-[11px] text-muted text-center">Kniffel › Poker › Full House › Straße › Drilling › Zwei Paare › Paar. Gewinn zahlt 1,97×, Gleichstand = Einsatz zurück.</p>
    </CasinoPage>
  )
}
