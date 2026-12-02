import { useState } from 'react'
import { BetPicker } from '../../components/Coins'
import { BigButton, CasinoPage, Outcome, PlayingCard, fmtX, useCasinoApi } from './common'
import { fx } from '../../lib/fx'

interface HView { id: string; bet: number; card: number; history: number[]; mult: number; steps: number; status: string; up: number | null; down: number | null; payout?: number; coins?: number; win?: boolean }
// Wert 2..14 → Kartencode 0..51 (Farbe nur Deko)
const toCard = (v: number, i: number) => ((v === 14 ? 0 : v - 1) + 13 * ((v * 7 + i) % 4))
const NAME = (v: number) => (v === 14 ? 'Ass' : v === 13 ? 'König' : v === 12 ? 'Dame' : v === 11 ? 'Bube' : String(v))

export function HiLo() {
  const { coins, call, setCoins } = useCasinoApi()
  const [bet, setBet] = useState(20)
  const [v, setV] = useState<HView | null>(null)
  const [busy, setBusy] = useState(false)
  const open = v?.status === 'open'

  const start = async () => {
    setBusy(true)
    const r = await call<HView>('hilo_start', { p_bet: bet })
    setBusy(false)
    if (r) { setV(r); setCoins(r.coins); fx.hold() }
  }
  const guess = async (dir: 'up' | 'down') => {
    setBusy(true)
    const r = await call<HView>('hilo_guess', { p_id: v!.id, p_dir: dir })
    setBusy(false)
    if (!r) return
    setV(r)
    if (r.win) fx.score(); else { fx.zero(); setCoins(r.coins) }
  }
  const cashout = async () => {
    setBusy(true)
    const r = await call<HView>('hilo_cashout', { p_id: v!.id })
    setBusy(false)
    if (r) { setV(r); setCoins(r.coins); fx.win() }
  }

  return (
    <CasinoPage title="Höher oder Tiefer">
      <div className="glass rounded-[28px] p-5 flex flex-col items-center gap-4 bg-[radial-gradient(circle_at_50%_30%,rgba(10,143,69,.35),transparent_70%)]">
        <div className="flex gap-1 h-[70px] items-end overflow-x-auto no-scrollbar max-w-full">
          {(v?.history ?? []).slice(0, -1).slice(-6).map((c, i) => <div key={i} className="opacity-60"><PlayingCard c={toCard(c, i)} small /></div>)}
        </div>
        <div className="scale-125 my-2" data-testid="hilo-card">
          {v ? <PlayingCard key={v.history.length} c={toCard(v.history[v.history.length - 1], v.history.length - 1)} /> : <PlayingCard hidden />}
        </div>
        <div className="text-sm text-muted font-bold">{v ? `${NAME(v.card)} · ${v.steps} richtig in Folge` : 'Rate die nächste Karte'}</div>
        <div className="font-mono font-black text-3xl text-gold" data-testid="hilo-mult">{fmtX(v && v.status !== 'lost' ? v.mult : 1)}</div>
      </div>
      <Outcome payout={v && v.status !== 'open' ? v.payout ?? null : null} bet={v?.bet ?? bet} show={!!v && v.status !== 'open'} />
      {open ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || !v!.up} onClick={() => guess('up')} data-testid="guess-up"
              className="h-20 rounded-2xl btn-primary font-black text-lg disabled:opacity-30 flex flex-col items-center justify-center">
              ⬆️ Höher<span className="text-xs text-white/80">{v!.up ? `× ${String(v!.up).replace('.', ',')}` : 'geht nicht'}</span>
            </button>
            <button type="button" disabled={busy || !v!.down} onClick={() => guess('down')} data-testid="guess-down"
              className="h-20 rounded-2xl bg-[#5b2bd6] font-black text-lg disabled:opacity-30 flex flex-col items-center justify-center">
              ⬇️ Tiefer<span className="text-xs text-white/80">{v!.down ? `× ${String(v!.down).replace('.', ',')}` : 'geht nicht'}</span>
            </button>
          </div>
          <BigButton onClick={cashout} disabled={busy || v!.steps === 0} testid="cashout">
            {v!.steps === 0 ? 'Erst einmal raten' : `EINSACKEN · ${Math.floor(v!.bet * v!.mult).toLocaleString('de-DE')}`}
          </BigButton>
        </>
      ) : (
        <>
          <BetPicker bet={bet} setBet={setBet} max={Math.max(1, coins)} disabled={busy} />
          <BigButton onClick={start} disabled={busy || bet > coins} testid="spin">🃏 KARTE ZIEHEN</BigButton>
        </>
      )}
      <p className="text-[11px] text-muted text-center">Gleich hoch zählt als verloren. Je unwahrscheinlicher dein Tipp, desto mehr gibt’s.</p>
    </CasinoPage>
  )
}
