// 🎮 Spielesaal-Statistik: pro Spiel Kopf-Kacheln, Glücks-Check, Spielspezifisches, Verlauf, Gegner, Rangliste
import { Portrait } from '../components/Avatar'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { supabase } from '../lib/supabase'
import { Spinner } from '../components/ui'
import { GAMES, type GameKind, type SaalGame } from './match/types'
import { NewMatchSheet } from './match/NewMatch'

interface Kpi { label: string; value: string; sub?: string }
interface Detail { kpis: Kpi[]; luck: { title: string; note: string; bars: { label: string; actual: number; expected: number }[] }; records: { label: string; value: string }[] }
interface MS {
  played: number; wins: number; losses: number; draws: number
  byKind: Record<'live' | 'async' | 'bot', { played: number; wins: number }>
  form: { played: number; wins: number }
  streak: { current: number; best: number }
  avgMin: number | null; avgMoves: number | null
  forfeits: { self: number; opp: number }; pot: number
  h2h: { id: string; name: string; bot: boolean; played: number; wins: number }[]
  history: { id: string; at: string; won: boolean; draw: boolean; kind: string; score: number; opps: string[] | null }[]
  detail: Detail | null
}
interface LB { id: string; name: string; played: number; wins: number; rate: number; me: boolean }

const pct = (x: number) => `${Math.round(x * 100)}%`
const KIND: Record<string, string> = { live: '⚡ Live', async: '📬 Nebenbei', bot: '🤖 Bot' }

export function SaalStats() {
  const ids = Object.keys(GAMES) as GameKind[]
  const [game, setGame] = useState<GameKind>(ids[0])
  const [ov, setOv] = useState<Record<string, { played: number; wins: number }>>({})
  const [s, setS] = useState<MS | null>(null)
  const [lb, setLb] = useState<LB[]>([])
  const [start, setStart] = useState<SaalGame | null>(null)
  const nav = useNavigate()
  useEffect(() => {
    supabase.rpc('match_overview').then(({ data }) => {
      const o = (data ?? {}) as Record<string, { played: number; wins: number }>
      setOv(o)
      const top = ids.slice().sort((a, b) => (o[b]?.played ?? 0) - (o[a]?.played ?? 0))[0]
      if (top && (o[top]?.played ?? 0) > 0) setGame(top)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    setS(null)
    supabase.rpc('match_stats', { p_game: game }).then(({ data }) => setS(data as MS))
    supabase.rpc('match_leaderboard', { p_game: game }).then(({ data }) => setLb((data ?? []) as LB[]))
  }, [game])

  const g = GAMES[game]
  return (
    <div className="px-4 flex flex-col gap-4" data-testid="saal-stats">
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1">
        {ids.map((k) => (
          <button key={k} onClick={() => setGame(k)} data-testid={`saal-stats-${k}`}
            className={`shrink-0 h-12 px-4 rounded-2xl font-bold text-sm flex items-center gap-2 ${game === k ? 'bg-white text-navy' : 'glass text-muted'}`}>
            <span className="text-lg">{GAMES[k].icon}</span>{GAMES[k].name}
            {(ov[k]?.played ?? 0) > 0 && <span className="font-mono text-[11px] opacity-70">{ov[k].played}</span>}
          </button>
        ))}
      </div>

      {!s ? <div className="grid place-items-center py-16"><Spinner /></div> : s.played === 0 ? (
        <div className="glass rounded-3xl p-6 text-center" data-testid="saal-stats-empty">
          <div className="text-5xl mb-2">{g.icon}</div>
          <div className="font-bold mb-1">Noch keine Partie {g.name}</div>
          <div className="text-sm text-muted mb-4">Spiel eine Runde – gegen Kumpels oder erstmal gegen einen Bot.</div>
          <button onClick={() => (game === 'poker' ? nav('/casino/poker') : setStart(game))} className="btn-primary w-full h-12 rounded-2xl font-bold" data-testid="saal-stats-start">{g.icon} Jetzt spielen</button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Tile label="Partien" value={s.played} sub={`${s.wins}S · ${s.losses}N${s.draws ? ` · ${s.draws}U` : ''}`} />
            <Tile label="Siegquote" value={pct(s.wins / s.played)} sub={s.form.played >= 5 ? `Form: ${pct(s.form.wins / s.form.played)} (letzte ${s.form.played})` : undefined} accent />
            <Tile label="Serie" value={s.streak.current} sub={`beste: ${s.streak.best} Siege am Stück`} />
            <Tile label={s.detail?.records[0]?.label ?? 'Rekord'} value={s.detail?.records[0]?.value ?? '–'} gold small />
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(['live', 'async', 'bot'] as const).map((k) => (
              <Tile key={k} label={KIND[k]} value={s.byKind[k].played ? pct(s.byKind[k].wins / s.byKind[k].played) : '–'} sub={`${s.byKind[k].played} Partien`} small />
            ))}
          </div>

          {s.detail && s.detail.luck.bars.length > 0 && (
            <Card title={`🍀 ${s.detail.luck.title}`} sub={s.detail.luck.note}>
              <div className="flex flex-col gap-2" data-testid="saal-luck">
                {s.detail.luck.bars.map((b) => {
                  const max = Math.max(b.expected * 2, b.actual, 0.01)
                  const diff = b.expected ? b.actual / b.expected - 1 : 0
                  return (
                    <div key={b.label} className="flex items-center gap-2">
                      <span className="w-20 text-xs font-bold truncate">{b.label}</span>
                      <div className="relative flex-1 h-4 rounded-full bg-white/10 overflow-hidden">
                        <motion.div initial={{ width: 0 }} animate={{ width: `${(b.actual / max) * 100}%` }} className={`h-full rounded-full ${diff >= 0 ? 'bg-win' : 'bg-loss'}`} />
                        <div className="absolute top-0 bottom-0 w-0.5 bg-white" style={{ left: `${(b.expected / max) * 100}%` }} />
                      </div>
                      <span className="w-14 text-right font-mono text-xs">{b.expected < 0.5 ? pct(b.actual) : b.actual.toFixed(1).replace('.', ',')}</span>
                    </div>
                  )
                })}
                <div className="text-[10px] text-muted">Weißer Strich = erwartet. Grün = mehr Glück als Statistik.</div>
              </div>
            </Card>
          )}

          {s.detail && (
            <Card title={`${g.icon} ${g.name}`}>
              <div className="grid grid-cols-2 gap-2">
                {s.detail.kpis.map((k) => <Tile key={k.label} label={k.label} value={k.value} sub={k.sub} small />)}
                {s.avgMin != null && <Tile label="Ø Dauer" value={`${s.avgMin} min`} small />}
                {s.pot !== 0 && <Tile label="Einsatz-Bilanz" value={`${s.pot > 0 ? '+' : ''}${s.pot}`} sub="Coins aus Pötten" small gold={s.pot > 0} />}
                {(s.forfeits.self > 0 || s.forfeits.opp > 0) && <Tile label="Aufgegeben" value={`${s.forfeits.self} / ${s.forfeits.opp}`} sub="du / Gegner" small />}
              </div>
              {s.detail.records.length > 1 && (
                <div className="mt-3 flex flex-col gap-1">
                  {s.detail.records.slice(1).map((r) => (
                    <div key={r.label} className="flex justify-between text-sm"><span className="text-muted">🏅 {r.label}</span><span className="font-mono font-bold text-gold">{r.value}</span></div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {s.h2h.length > 0 && (
            <Card title="🥊 Gegner">
              <div className="flex flex-col gap-2" data-testid="saal-h2h">
                {s.h2h.slice(0, 8).map((o) => (
                  <div key={o.id} className="flex items-center gap-3">
                    <span className="relative w-9 h-9 shrink-0 rounded-full bg-gradient-to-br from-hertha-light to-hertha grid place-items-center font-black text-sm">{o.bot ? '🤖' : <Portrait id={o.id} name={o.name} />}</span>
                    <span className="flex-1 font-bold truncate">{o.name}</span>
                    <span className="font-mono text-sm"><span className="text-win">{o.wins}</span> : <span className="text-loss">{o.played - o.wins}</span></span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card title="📜 Verlauf">
            <div className="flex flex-col gap-1.5" data-testid="saal-history">
              {s.history.slice(0, 15).map((h) => (
                <Link key={h.id} to={`/match/${h.id}`} className="flex items-center gap-2 text-sm">
                  <span className={`w-7 h-7 rounded-lg grid place-items-center font-black text-xs ${h.won ? 'bg-win/25 text-win' : h.draw ? 'bg-white/10' : 'bg-loss/25 text-loss'}`}>{h.won ? 'S' : h.draw ? 'U' : 'N'}</span>
                  <span className="flex-1 truncate">gegen {(h.opps ?? []).join(', ') || '–'}</span>
                  <span className="text-[11px] text-muted">{KIND[h.kind] ?? h.kind}</span>
                  <span className="text-[11px] text-muted font-mono w-12 text-right">{new Date(h.at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span>
                </Link>
              ))}
            </div>
          </Card>
        </>
      )}

      <Card title={`🏆 Rangliste ${g.name}`} sub="ab 10 Partien gegen Menschen, nach Siegquote">
        {lb.length === 0 ? <div className="text-sm text-muted">Noch niemand mit 10 Partien – ran da!</div> : (
          <div className="flex flex-col gap-2" data-testid="saal-board">
            {lb.map((b, i) => (
              <div key={b.id} className={`flex items-center gap-3 rounded-xl px-2 py-1.5 ${b.me ? 'ring-2 ring-cyan' : ''}`}>
                <span className={`w-7 text-center font-black ${i === 0 ? 'text-gold' : 'text-muted'}`}>{i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
                <span className="flex-1 font-bold truncate">{b.name}</span>
                <span className="text-[11px] text-muted">{b.played} P.</span>
                <span className="font-mono font-black w-12 text-right">{pct(b.rate)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
      <NewMatchSheet game={start} onClose={() => setStart(null)} />
    </div>
  )
}

function Tile({ label, value, sub, accent, gold, small }: { label: string; value: string | number; sub?: string; accent?: boolean; gold?: boolean; small?: boolean }) {
  return (
    <div className={`glass rounded-2xl p-3 ${accent ? 'bg-hertha/30' : ''}`}>
      <div className="text-[11px] text-muted font-semibold truncate">{label}</div>
      <div className={`font-mono font-black ${small ? 'text-lg' : 'text-2xl'} leading-tight truncate ${gold ? 'text-gold' : ''}`}>{value}</div>
      {sub && <div className="text-[10px] text-muted leading-tight">{sub}</div>}
    </div>
  )
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="glass rounded-3xl p-4">
      <div className="font-bold">{title}</div>
      {sub && <div className="text-[11px] text-muted mb-2">{sub}</div>}
      <div className={sub ? '' : 'mt-2'}>{children}</div>
    </div>
  )
}
