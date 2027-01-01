// Dein Abend am Tisch: bestes Blatt, schlechteste Karten, größter Gewinn, teuerste Hand und ein paar Zahlen
import { useEffect, useState } from 'react'
import { Sheet, Spinner } from '../../components/ui'
import { handName } from '../../games/poker/rules'
import { supabase } from '../../lib/supabase'
import { PCard, fmt } from './parts'

interface HandPick { n: number; hand: number[]; board: number[]; net: number; fold: boolean; score?: number; played?: boolean }
interface RecapData {
  hands: number; won: number; vpip: number; showdowns: number; showdownsWon: number; quiet: number; pairs: number; top: number; net: number
  picks: Partial<Record<'best' | 'worst' | 'win' | 'loss', HandPick>>
}
const plus = (n: number) => `${n > 0 ? '+' : ''}${fmt(n)}`
const part = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : '–')

export function Recap({ id }: { id: string }) {
  const [r, setR] = useState<RecapData | null | false>(null)
  useEffect(() => { supabase.rpc('poker_recap', { p_id: id }).then(({ data, error }) => setR(error ? false : (data as RecapData))) }, [id])
  if (r === null) return <div className="grid place-items-center py-8"><Spinner /></div>
  if (!r || !r.hands) return <p className="text-sm text-muted text-center py-4">Noch keine Hand zu Ende gespielt.</p>
  const p = r.picks
  return (
    <div className="flex flex-col gap-2 text-left" data-testid="poker-recap">
      <Pick label="Bestes Blatt" p={p.best} text={p.best?.score !== undefined ? handName(p.best.score) : ''} />
      <Pick label="Schlechteste Karten" p={p.worst} text={p.worst?.net && p.worst.net > 0 ? 'Und trotzdem gewonnen' : p.worst?.played ? 'Mitgegangen' : 'Gleich weggelegt'} />
      <Pick label="Größter Gewinn" p={p.win} />
      <Pick label="Teuerste Hand" p={p.loss} />
      <div className="grid grid-cols-3 gap-1.5">
        {[['Gewonnen', part(r.won, r.hands), `${r.won} von ${r.hands} Händen`], ['Mitgegangen', part(r.vpip, r.hands), 'freiwillig'], ['Showdowns', `${r.showdownsWon} / ${r.showdowns}`, 'gewonnen'],
          ['Ohne Zeigen', `${r.quiet}×`, 'alle gepasst'], ['Paare', `${r.pairs}×`, 'auf der Hand'], ['Top-Karten', `${r.top}×`, 'beste 10 %']].map(([l, v, s]) => (
          <div key={l} className="rounded-xl bg-white/6 px-2 py-2"><div className="text-[11px] text-muted font-semibold">{l}</div><div className="font-mono font-black leading-tight">{v}</div><div className="text-[11px] text-muted leading-tight">{s}</div></div>
        ))}
      </div>
    </div>
  )
}

function Pick({ label, p, text }: { label: string; p?: HandPick; text?: string }) {
  if (!p) return null
  return (
    <div className="rounded-2xl bg-white/6 p-2.5">
      <div className="flex items-baseline gap-2"><span className="font-black text-sm">{label}</span><span className="flex-1 text-xs text-muted truncate">{text || `Hand ${p.n}`}</span><span className={`font-mono font-black text-sm ${p.net > 0 ? 'text-win' : p.net < 0 ? 'text-loss' : 'text-muted'}`}>{plus(p.net)}</span></div>
      <div className="flex items-center gap-1 mt-1.5">{p.hand.map((c) => <PCard key={c} c={c} w={34} />)}<span className="w-2" />{p.board.map((c) => <PCard key={c} c={c} w={28} />)}{!p.board.length && <span className="text-xs text-muted">Schluss vor dem Flop</span>}</div>
    </div>
  )
}

export function RecapSheet({ id, open, title, onClose, onHome }: { id: string; open: boolean; title: string; onClose: () => void; onHome: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-3 pb-3" data-testid="poker-recap-sheet">
        {open && <Recap id={id} />}
        <div className="flex gap-2"><button type="button" onClick={onClose} data-testid="recap-watch" className="flex-1 h-14 rounded-2xl bg-white/12 font-black">Zuschauen</button>
          <button type="button" onClick={onHome} data-testid="recap-home" className="flex-1 h-14 rounded-2xl btn-primary font-black">Zum Poker</button></div>
      </div>
    </Sheet>
  )
}
