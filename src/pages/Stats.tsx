import { Portrait, FaceDot } from '../components/Avatar'
import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { supabase } from '../lib/supabase'
import { Page, Spinner, TopBar } from '../components/ui'
import { CATEGORIES, kit } from '../lib/scoring'
import { Face } from '../components/Die'
import { useAuth } from '../lib/auth'
import { resolveDice } from '../lib/cosmetics'
import { CasinoStats } from './CasinoStats'
import { SaalStats } from './SaalStats'

interface StatsData {
  /** 6er-Kniffel, extra gezählt */
  six?: { games: number; duels: number; wins: number; best: number | null; avg: number | null; kniffels: number }
  games: number; duels: number; wins: number; losses: number; draws: number
  best: number | null; avg: number | null; upperBonusRate: number | null
  kniffels: number; kniffelRolls: number; rolls: number; diceRolled: number
  faces: Record<string, number> | null; avgRollsPerTurn: number | null
  categories: Record<string, { avg: number; zeros: number; hits: number; n: number }>
  history: { id: string; at: string; total: number; mode: string; opp: string | null; oppTotal: number | null; result: string }[]
  opponents: { id: string; name: string; games: number; wins: number; losses: number; best: number }[]
}

const pct = (x: number) => `${Math.round(x * 100)}%`



export function Stats() {
  const { profile } = useAuth()
  const [s, setS] = useState<StatsData | null>(null)
  const [board, setBoard] = useState<{ id: string; name: string; level: number; xp: number; coins: number; wins: number; games: number }[]>([])
  const [tab, setTab] = useState<'me' | 'saal' | 'casino' | 'board'>('me')
  useEffect(() => {
    supabase.rpc('player_stats').then(({ data }) => setS(data as StatsData))
    supabase.rpc('leaderboard').then(({ data }) => setBoard(data ?? []))
  }, [])
  if (!s) return <Page><TopBar title="Statistiken" /><div className="grid place-items-center py-20"><Spinner /></div></Page>

  const winRate = s.duels ? s.wins / s.duels : 0
  return (
    <Page>
      <TopBar title="Statistiken" />
      <div className="px-4 mb-4">
        <div className="glass rounded-3xl p-1 flex">
          {([['me', '🎲 Kniffel'], ['saal', '🎮 Saal'], ['casino', '🎰 Casino'], ['board', '🏆 Rang']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} data-testid={`stats-${k}`} className={`flex-1 py-2.5 rounded-[20px] font-bold text-sm ${tab === k ? 'bg-white text-navy' : 'text-muted'}`}>{l}</button>
          ))}
        </div>
      </div>
      {tab === 'saal' ? <SaalStats /> : tab === 'casino' ? <CasinoStats /> : tab === 'board' ? (
        <div className="px-4 flex flex-col gap-2" data-testid="leaderboard">
          {board.map((b, i) => (
            <div key={b.id} className={`glass rounded-2xl p-3 flex items-center gap-3 ${b.id === profile!.id ? 'ring-2 ring-cyan' : ''}`}>
              <span className={`w-8 text-center font-black text-lg ${i === 0 ? 'text-gold' : i < 3 ? 'text-white' : 'text-muted'}`}>{i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
              <span className="relative w-10 h-10 rounded-full bg-gradient-to-br from-hertha-light to-hertha grid place-items-center font-black">
                <Portrait id={b.id} name={b.name} />
                <span className="absolute -bottom-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-gold text-night text-[10px] font-black grid place-items-center">{b.level}</span>
              </span>
              <div className="flex-1 min-w-0">
                <div className="font-bold truncate">{b.name}</div>
                <div className="text-[11px] text-muted">{b.wins} Siege · {b.games} Spiele</div>
              </div>
              <div className="text-right">
                <div className="font-mono font-black">{b.xp.toLocaleString('de-DE')}</div>
                <div className="text-[10px] text-muted font-bold">XP</div>
              </div>
            </div>
          ))}
        </div>
      ) : (
      <div className="px-4 flex flex-col gap-4" data-testid="stats">
        <div className="grid grid-cols-3 gap-2">
          <Tile label="Spiele" value={s.games} />
          <Tile label="Siegquote" value={s.duels ? pct(winRate) : '–'} sub={s.duels ? `${s.wins}S · ${s.losses}N${s.draws ? ` · ${s.draws}U` : ''}` : 'noch kein Duell'} accent />
          <Tile label="Ø Punkte" value={s.avg ?? '–'} />
          <Tile label="Rekord" value={s.best ?? '–'} gold />
          <Tile label="Kniffel" value={s.kniffels} sub={`${s.kniffelRolls}× gewürfelt`} />
          <Tile label="Würfe" value={s.rolls} sub={s.avgRollsPerTurn ? `Ø ${s.avgRollsPerTurn} pro Zug` : undefined} />
        </div>

        {!!s.six?.games && (
          <div className="glass rounded-2xl p-3" data-testid="stats-six">
            <div className="font-black text-sm mb-1">🎲 6er-Kniffel</div>
            <div className="text-sm text-muted">{s.six.games} Spiele · {s.six.wins}/{s.six.duels} Siege · Rekord <b className="text-gold">{s.six.best}</b> · Ø {s.six.avg} · {s.six.kniffels}× 6 Gleiche</div>
          </div>
        )}

        {s.games === 0 && !s.six?.games && s.rolls === 0 && (
          <div className="glass rounded-3xl p-6 text-center text-muted">
            <div className="text-4xl mb-2">📊</div>
            Noch keine Daten. Spiel eine Runde – jeder Wurf wird gezählt!
          </div>
        )}

        {s.diceRolled > 0 && <FaceChart faces={s.faces ?? {}} total={s.diceRolled} dice={resolveDice(profile!.dice)} />}
        {s.history.length > 1 && <HistoryChart history={s.history} avg={s.avg ?? 0} />}

        {s.games > 0 && (
          <Card title="Felder" sub={`Ø Punkte & Trefferquote · Bonus geholt: ${pct(s.upperBonusRate ?? 0)}`}>
            <div className="flex flex-col">
              {CATEGORIES.map((c) => {
                const d = s.categories?.[c] ?? { avg: 0, zeros: 0, hits: 0, n: 0 }
                const rate = d.n ? d.hits / d.n : 0
                return (
                  <div key={c} className="flex items-center gap-3 py-1.5 border-b border-white/5 last:border-0">
                    <div className="w-28 text-sm font-semibold truncate">{kit().labels[c]}</div>
                    <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
                      <motion.div initial={{ width: 0 }} animate={{ width: pct(rate) }} className="h-full rounded-full bg-hertha-light" />
                    </div>
                    <div className="w-10 text-right font-mono text-xs text-muted">{pct(rate)}</div>
                    <div className="w-10 text-right font-mono text-sm font-bold">{d.avg}</div>
                  </div>
                )
              })}
            </div>
          </Card>
        )}

        {s.opponents.length > 0 && (
          <Card title="Direkter Vergleich">
            {s.opponents.map((o) => (
              <div key={o.id} className="flex items-center gap-3 py-2 border-b border-white/5 last:border-0">
                <FaceDot id={o.id} name={o.name} className="w-9 h-9" />
                <div className="flex-1 min-w-0">
                  <div className="font-bold truncate">{o.name}</div>
                  <div className="text-xs text-muted">{o.games} Spiele · dein Rekord {o.best}</div>
                </div>
                <div className="font-mono font-black text-lg"><span className="text-win">{o.wins}</span><span className="text-muted">:</span><span className="text-loss">{o.losses}</span></div>
              </div>
            ))}
          </Card>
        )}

        {s.history.length > 0 && (
          <Card title="Letzte Spiele">
            {s.history.slice(0, 15).map((h) => (
              <div key={h.id} className="flex items-center gap-3 py-2 border-b border-white/5 last:border-0">
                <span className={`w-14 text-center text-[11px] font-black rounded-full py-0.5 ${h.result === 'win' ? 'bg-win/20 text-win' : h.result === 'loss' ? 'bg-loss/20 text-loss' : 'bg-white/10 text-muted'}`}>
                  {h.result === 'win' ? 'SIEG' : h.result === 'loss' ? 'NIEDERL.' : h.result === 'draw' ? 'REMIS' : 'SOLO'}
                </span>
                <div className="flex-1 min-w-0 text-sm truncate">{h.opp ? `vs ${h.opp}` : 'Training'}</div>
                <div className="font-mono font-bold">{h.total}{h.oppTotal !== null && <span className="text-muted text-xs"> : {h.oppTotal}</span>}</div>
                <div className="text-[11px] text-muted w-12 text-right">{new Date(h.at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</div>
              </div>
            ))}
          </Card>
        )}
      </div>
      )}
    </Page>
  )
}

function Tile({ label, value, sub, accent, gold }: { label: string; value: string | number; sub?: string; accent?: boolean; gold?: boolean }) {
  return (
    <div className={`glass rounded-2xl p-3 ${accent ? 'bg-hertha/30' : ''}`}>
      <div className="text-[11px] text-muted font-semibold">{label}</div>
      <div className={`font-mono font-black text-2xl leading-tight ${gold ? 'text-gold' : ''}`}>{value}</div>
      {sub && <div className="text-[10px] text-muted leading-tight">{sub}</div>}
    </div>
  )
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="glass rounded-3xl p-4">
      <div className="font-black text-lg leading-tight">{title}</div>
      {sub && <div className="text-xs text-muted mb-2">{sub}</div>}
      <div className={sub ? '' : 'mt-2'}>{children}</div>
    </section>
  )
}

/** Glücks-Check: Wie oft kam welche Augenzahl (nur frisch gewürfelte Würfel)? */
function FaceChart({ faces, total, dice }: { faces: Record<string, number>; total: number; dice: ReturnType<typeof resolveDice> }) {
  const [sel, setSel] = useState<number | null>(null)
  const vals = [1, 2, 3, 4, 5, 6].map((v) => (faces[v] ?? 0) / total)
  const max = Math.max(0.25, ...vals)
  const H = 140
  const expected = 1 / 6
  return (
    <Card title="Glücks-Check" sub={`${total.toLocaleString('de-DE')} Würfel geworfen · Linie = fair (16,7 %)`}>
      <div className="relative" style={{ height: H + 46 }}>
        <div className="absolute inset-x-0 border-t border-dashed border-white/35" style={{ top: H - (expected / max) * H }} />
        <div className="absolute inset-x-0 top-0 flex items-end gap-3 px-1" style={{ height: H }}>
          {vals.map((v, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setSel(sel === i ? null : i)}
              className="flex-1 h-full flex items-end relative"
              aria-label={`${i + 1}: ${(v * 100).toFixed(1)} %`}
            >
              {sel === i && (
                <span className="absolute left-1/2 -translate-x-1/2 -top-1 z-10 whitespace-nowrap rounded-lg bg-white text-navy text-[11px] font-black px-2 py-1 shadow-lg" style={{ top: H - (v / max) * H - 30 }}>
                  {(v * 100).toFixed(1)} % · {faces[i + 1] ?? 0}×
                </span>
              )}
              <motion.span
                initial={{ height: 0 }}
                animate={{ height: (v / max) * H }}
                transition={{ delay: i * 0.05 }}
                className={`w-full rounded-t-[4px] ${sel === null || sel === i ? 'bg-hertha-light' : 'bg-hertha-light/40'}`}
              />
            </button>
          ))}
        </div>
        <div className="absolute inset-x-0 flex gap-3 px-1" style={{ top: H + 8 }}>
          {[1, 2, 3, 4, 5, 6].map((v) => (
            <div key={v} className="flex-1 flex justify-center">
              <div className="relative w-7 h-7"><Face value={v} style={dice} size={28} /></div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}

function HistoryChart({ history, avg }: { history: StatsData['history']; avg: number }) {
  const pts = [...history].reverse().slice(-30)
  const [sel, setSel] = useState<number | null>(null)
  const W = 320, H = 130, P = 6
  const lo = Math.max(0, Math.min(...pts.map((p) => p.total)) - 20)
  const hi = Math.max(...pts.map((p) => p.total)) + 20
  const x = (i: number) => P + (i / Math.max(1, pts.length - 1)) * (W - 2 * P)
  const y = (v: number) => H - P - ((v - lo) / (hi - lo)) * (H - 2 * P)
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(' ')
  const sp = sel !== null ? pts[sel] : null
  return (
    <Card title="Punkteverlauf" sub={sp ? `${new Date(sp.at).toLocaleDateString('de-DE')} · ${sp.total} Punkte${sp.opp ? ` vs ${sp.opp}` : ''}` : `Letzte ${pts.length} Spiele · gestrichelt = Ø ${avg}`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto touch-none"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
          const i = Math.round((((e.clientX - r.left) / r.width) * W - P) / ((W - 2 * P) / Math.max(1, pts.length - 1)))
          setSel(Math.max(0, Math.min(pts.length - 1, i)))
        }}
        onPointerLeave={() => setSel(null)}
      >
        <defs>
          <linearGradient id="hist" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2b8cff" stopOpacity=".35" /><stop offset="1" stopColor="#2b8cff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={P} x2={W - P} y1={y(avg)} y2={y(avg)} stroke="rgba(255,255,255,.35)" strokeDasharray="4 4" />
        <path d={`${d} L${x(pts.length - 1)},${H} L${x(0)},${H} Z`} fill="url(#hist)" />
        <path d={d} fill="none" stroke="#2b8cff" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {sel !== null && (
          <>
            <line x1={x(sel)} x2={x(sel)} y1={0} y2={H} stroke="rgba(255,255,255,.3)" />
            <circle cx={x(sel)} cy={y(pts[sel].total)} r="5" fill="#2b8cff" stroke="#001127" strokeWidth="2" />
          </>
        )}
      </svg>
    </Card>
  )
}
