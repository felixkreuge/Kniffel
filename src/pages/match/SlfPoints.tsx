// Stadt, Land, Fluss: Wofür gibt es wie viele Punkte? Legende, Begründung je Antwort, alle Runden
import { Sheet } from '../../components/ui'
import { slfFirst, slfNorm, slfScore, slfVotesNeeded } from '../../games/slf/rules'
import type { Match, MatchPlayer } from './types'

type Answers = Record<string, Record<string, string>>
type Votes = Record<string, Record<string, string[]>>
export interface SlfRound { round: number; letter: string; answers: Answers; points: Record<string, Record<string, number>>; votes: Votes }

const COLOR: Record<number, string> = { 20: 'bg-gold text-night', 10: 'bg-win text-night', 5: 'bg-cyan text-night', 0: 'bg-white/10 text-muted' }
export const Points = ({ p }: { p: number }) => <span className={`shrink-0 w-11 h-7 rounded-lg grid place-items-center font-mono font-black text-sm ${COLOR[p] ?? COLOR[0]}`}>{p ? `+${p}` : '0'}</span>

/** Warum gibt es diese Punkte? n = Mitspieler, die noch dabei sind */
export function why(ans: string, letter: string, votes: number, p: number, n: number) {
  if (slfNorm(ans) === '') return 'nichts geschrieben'
  if (slfFirst(ans) !== letter.toLowerCase()) return 'falscher Buchstabe'
  if (p === 0 && votes) return 'abgelehnt 👎'
  const open = votes ? ` · 👎 ${votes} von ${slfVotesNeeded(n)}` : ''
  return (p === 20 ? 'als Einziger' : p === 5 ? 'doppelt' : 'eigene Antwort') + open
}

export function Legend({ n }: { n: number }) {
  const need = slfVotesNeeded(n)
  return (
    <div className="glass rounded-2xl p-3 flex flex-col gap-1.5 text-sm" data-testid="slf-legend">
      {([[20, 'Nur du hast etwas Gültiges'], [10, 'Andere haben auch was, aber etwas anderes'], [5, 'Jemand hat dasselbe wie du'], [0, 'Leer, falscher Buchstabe oder abgelehnt']] as const).map(([p, t]) => (
        <div key={p} className="flex items-center gap-3"><Points p={p} /><span className="leading-snug">{t}</span></div>
      ))}
      <div className="text-xs text-muted leading-snug mt-1">{need === 1 ? 'Ein 👎 reicht, dann ist die Antwort abgelehnt.' : `Ab ${need} 👎 ist eine Antwort abgelehnt (mehr als die Hälfte der anderen).`} Abgelehnte zählen nicht mit: Die anderen können dadurch mehr bekommen.</div>
    </div>
  )
}

export const sumOf = (pts?: Record<string, number>) => Object.values(pts ?? {}).reduce((a, b) => a + b, 0)
/** Punkte der laufenden Prüfung, wie der Server sie gerade werten würde */
export const preview = (cats: string[], letter: string, reveal: Answers, votes: Votes, n: number) => slfScore(cats, letter, reveal, votes, n)

/** Alle gespielten Runden mit jeder Antwort und ihren Punkten, neueste oben */
export function SlfRounds({ open, onClose, m, players, me }: { open: boolean; onClose: () => void; m: Match; players: MatchPlayer[]; me: string }) {
  const rounds = [...((m.state.history ?? []) as SlfRound[])].reverse()
  const totals = (m.state.totals ?? {}) as Record<string, number>
  const cats = (m.settings.cats as string[]) ?? []
  const order = [...players].sort((a, b) => (totals[b.user_id] ?? 0) - (totals[a.user_id] ?? 0))
  const name = (u: string) => (u === me ? 'Du' : players.find((p) => p.user_id === u)?.profiles?.display_name ?? '?')
  return (
    <Sheet open={open} onClose={onClose} title="📊 Punkte">
      <div className="flex flex-col gap-3 pb-2" data-testid="slf-rounds-sheet">
        <div className="overflow-x-auto no-scrollbar">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-muted"><th className="text-left font-bold py-1">Runde</th>{[...rounds].reverse().map((r) => <th key={r.round} className="px-2 font-black">{r.letter}</th>)}<th className="text-right font-bold pl-2">Gesamt</th></tr></thead>
            <tbody>{order.map((p) => (
              <tr key={p.user_id} className="border-t border-white/10">
                <td className="py-2 pr-2 font-bold max-w-28 truncate">{name(p.user_id)}</td>
                {[...rounds].reverse().map((r) => <td key={r.round} className="px-2 text-center font-mono">{r.points[p.user_id] ? sumOf(r.points[p.user_id]) : '–'}</td>)}
                <td className="pl-2 text-right font-mono font-black text-gold">{totals[p.user_id] ?? 0}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <Legend n={players.filter((p) => !p.forfeited).length} />
        {rounds.map((r, i) => (
          <details key={r.round} open={i === 0} className="glass rounded-2xl px-3" data-testid={`slf-round-${r.round}`}>
            <summary className="h-12 flex items-center gap-2 font-black cursor-pointer list-none"><span className="w-8 h-8 rounded-lg bg-gold text-night grid place-items-center">{r.letter}</span><span className="flex-1">Runde {r.round}</span><span className="text-sm text-muted font-bold">{r.points[me] ? `du +${sumOf(r.points[me])} ` : ''}▾</span></summary>
            <div className="flex flex-col gap-3 pb-3">
              {cats.map((c) => (
                <div key={c}>
                  <div className="text-xs font-black text-muted mb-1 break-words">{c}</div>
                  {Object.keys(r.answers ?? {}).map((u) => {
                    const a = (r.answers[u]?.[c] ?? '').trim(), p = r.points[u]?.[c] ?? 0
                    return <Row key={u} who={name(u)} a={a} p={p} text={why(a, r.letter, r.votes?.[u]?.[c]?.length ?? 0, p, Object.keys(r.answers).length)} />
                  })}
                </div>
              ))}
            </div>
          </details>
        ))}
        {!rounds.length && <div className="text-sm text-muted text-center">Nach der ersten Runde siehst du hier jede Antwort mit ihren Punkten.</div>}
      </div>
    </Sheet>
  )
}

export function Row({ who, a, p, text, children }: { who: string; a: string; p: number; text: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-1">
      <span className="w-14 shrink-0 text-xs text-muted truncate">{who}</span>
      <span className="flex-1 min-w-0 leading-tight"><span className={`block font-bold break-words ${p === 0 ? 'text-muted line-through' : ''}`}>{a || '—'}</span><span className="block text-xs text-muted">{text}</span></span>
      {children}
      <Points p={p} />
    </div>
  )
}
