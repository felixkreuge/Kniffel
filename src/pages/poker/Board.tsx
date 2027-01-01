// Poker-Rangliste der Runde: Turniersiege, Coins, bestes Blatt, gewonnene Hände
import { FaceDot } from '../../components/Avatar'
import { useEffect, useState } from 'react'
import { Spinner } from '../../components/ui'
import { handName } from '../../games/poker/rules'
import { supabase } from '../../lib/supabase'
import { fmt } from './parts'

interface Row { id: string; name: string; me: boolean; played: number; titles: number; net: number; hands: number; won: number; best: number | null }
type Key = 'titles' | 'net' | 'best' | 'won'
const KEYS: [Key, string][] = [['titles', 'Turniersiege'], ['net', 'Coins'], ['best', 'Blatt'], ['won', 'Hände']]
const rate = (r: Row) => (r.hands >= 20 ? r.won / r.hands : -1)
const val = (r: Row, k: Key) => (k === 'won' ? rate(r) : r[k] ?? -1)
const show = (r: Row, k: Key) => (k === 'titles' ? String(r.titles) : k === 'net' ? `${r.net > 0 ? '+' : ''}${fmt(r.net)}` : k === 'best' ? (r.best ? handName(r.best) : '–') : rate(r) < 0 ? '–' : `${Math.round(rate(r) * 100)} %`)

export function PokerBoard() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [k, setK] = useState<Key>('titles')
  useEffect(() => { supabase.rpc('poker_board').then(({ data }) => setRows((data ?? []) as Row[])) }, [])
  const list = [...(rows ?? [])].sort((a, b) => val(b, k) - val(a, k) || b.played - a.played)
  return (
    <section className="glass rounded-3xl p-3" data-testid="poker-rangliste">
      <div className="font-black text-lg px-1 mb-2">🏆 Rangliste</div>
      <div className="flex gap-1 mb-2">{KEYS.map(([x, l]) => <button key={x} type="button" onClick={() => setK(x)} aria-pressed={k === x} data-testid={`board-${x}`} className={`flex-1 h-12 rounded-xl text-xs font-black ${k === x ? 'bg-white text-navy' : 'bg-white/8 text-muted'}`}>{l}</button>)}</div>
      {!rows ? <div className="grid place-items-center py-6"><Spinner /></div> : !list.length ? <p className="text-sm text-muted text-center py-4">Noch keine Partie zu Ende gespielt. Der erste Platz ist frei.</p>
        : list.slice(0, 20).map((r, i) => (
          <div key={r.id} className={`flex items-center gap-2 rounded-xl px-2 min-h-12 ${r.me ? 'ring-2 ring-cyan' : ''}`}>
            <span className="w-7 text-center font-black">{['🥇', '🥈', '🥉'][i] ?? i + 1}</span>
            <FaceDot id={r.id} name={r.name} />
            <span className="flex-1 min-w-0"><span className="block font-bold truncate">{r.name}</span><span className="block text-xs text-muted">{r.played} {r.played === 1 ? 'Partie' : 'Partien'} · {fmt(r.hands)} Hände</span></span>
            <span className={`font-black text-right text-sm max-w-[46%] ${k === 'net' ? (r.net > 0 ? 'text-win' : r.net < 0 ? 'text-loss' : '') : 'text-gold'}`}>{show(r, k)}</span>
          </div>
        ))}
      {k === 'won' && <p className="text-xs text-muted px-1 mt-1">Anteil gewonnener Hände, ab 20 Händen.</p>}
    </section>
  )
}
