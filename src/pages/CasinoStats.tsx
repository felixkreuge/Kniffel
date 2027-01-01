import { ReactNode, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Spinner } from '../components/ui'
import { CoinIcon } from '../components/Coins'
import { fmt } from '../lib/levels'
import type { ShopItem } from '../lib/types'

interface GameStat { plays: number; wagered: number; paidOut: number; net: number; wins: number; best: number }
interface CS {
  plays: number; wagered: number; paidOut: number; net: number; wins: number; avgBet: number | null
  biggestWin: { game: string; payout: number; bet: number; at: string } | null
  biggestLoss: { game: string; bet: number; at: string } | null
  games: Record<string, GameStat>
  peak: { net: number; at: string; n: number } | null
  timeline: [number, number][]
  longestWin: number; longestLoss: number
  bestDay: { day: string; net: number } | null; worstDay: { day: string; net: number } | null
  freeSpins: number; bonusRounds: number
  luckyNumber: { n: number; hits: number } | null; jackpots: number
  sources: Record<string, number>
}

const GAME: Record<string, { name: string; icon: string }> = {
  deluxe: { name: 'Goldener Bär Deluxe', icon: '🏆' }, slots: { name: 'Einarmiger Bandit', icon: '🎰' },
  roulette: { name: 'Roulette', icon: '🎡' }, wheel: { name: 'Glücksrad', icon: '🎯' },
  overunder: { name: 'Über/Unter 7', icon: '🎲' }, coinflip: { name: 'Münzwurf', icon: '🪙' },
  penalty: { name: 'Elfmeterschießen', icon: '⚽' }, crash: { name: 'Rakete', icon: '🚀' }, mines: { name: 'Minenfeld', icon: '💣' }, plinko: { name: 'Plinko', icon: '🔺' },
  hilo: { name: 'Höher/Tiefer', icon: '⬆️' }, blackjack: { name: 'Blackjack', icon: '🃏' }, dicepoker: { name: 'Würfelpoker', icon: '🎲' },
  scratch: { name: 'Rubbellose', icon: '🎟️' }, duel: { name: 'Coin-Duell', icon: '⚔️' }, bears: { name: 'Bärenrennen', icon: '🐻' },
}
const SRC: Record<string, string> = { games: '🎲 Kniffel-Spiele', daily: '🎡 Tagesrad', levelup: '⭐ Level-Ups', casino: '🎰 Casino', jackpot: '🏆 Jackpot', shop: '🛍️ Shop-Einkäufe' }
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${fmt(Math.abs(n))}`
const day = (d: string) => new Date(d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
const time = (d: string) => new Date(d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export function CasinoStats() {
  const nav = useNavigate()
  const [s, setS] = useState<CS | null>(null)
  const [items, setItems] = useState<ShopItem[]>([])
  useEffect(() => {
    supabase.rpc('casino_stats').then(({ data }) => setS(data as CS))
    supabase.from('shop_items').select('*').order('price', { ascending: false }).then(({ data }) => setItems((data as ShopItem[]) ?? []))
  }, [])
  if (!s) return <div className="grid place-items-center py-20"><Spinner /></div>
  if (!s.plays) {
    return (
      <div className="px-4" data-testid="casino-stats">
        <div className="glass rounded-3xl p-6 text-center text-muted">
          <div className="text-4xl mb-2">🎰</div>
          Noch nicht gezockt. Sobald du im Casino spielst, siehst du hier, wo deine Coins hingehen.
          <button onClick={() => nav('/casino')} className="block mx-auto mt-4 h-11 px-5 rounded-2xl btn-gold font-black text-night">Ab ins Casino</button>
        </div>
      </div>
    )
  }

  const rtp = s.wagered ? s.paidOut / s.wagered : 0
  const games = Object.entries(s.games).sort((a, b) => a[1].net - b[1].net)
  const worst = games[0]
  const best = games[games.length - 1]
  const maxAbs = Math.max(1, ...games.map(([, g]) => Math.abs(g.net)))
  const peak = s.peak ?? { net: 0, at: '', n: 0 }
  const missed = peak.net - s.net
  const loss = -s.net
  const affordable = items.filter((i) => i.price > 0 && i.price <= Math.abs(s.net)).slice(0, 3)
  const sources = Object.entries(s.sources).filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1])
  const srcMax = Math.max(1, ...sources.map(([, v]) => Math.abs(v)))

  return (
    <div className="px-4 flex flex-col gap-4" data-testid="casino-stats">
      {/* Gesamtbilanz */}
      <motion.section initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        className={`rounded-[28px] p-5 text-center border ${s.net >= 0 ? 'bg-win/10 border-win/40' : 'bg-loss/10 border-loss/40'}`}>
        <div className="text-xs font-black tracking-[.2em] text-muted">CASINO-BILANZ</div>
        <div className={`font-mono font-black text-5xl mt-1 ${s.net >= 0 ? 'text-win' : 'text-loss'}`} data-testid="casino-net">{signed(s.net)}</div>
        <div className="text-sm text-muted mt-1">
          {fmt(s.plays)} Spiele · {fmt(s.wagered)} gesetzt · {fmt(s.paidOut)} zurück
        </div>
        <div className="mt-3 text-sm font-bold">
          {s.net >= 0 ? '🍀 Du hast die Bank bisher geschlagen!' : `Die Bank hat dir ${fmt(loss)} Coins abgenommen.`}
        </div>
      </motion.section>

      <div className="grid grid-cols-3 gap-2">
        <Tile label="Auszahlung" value={`${Math.round(rtp * 100)}%`} sub="vom Einsatz zurück" />
        <Tile label="Trefferquote" value={`${Math.round((s.wins / s.plays) * 100)}%`} sub={`${s.wins} Gewinne`} />
        <Tile label="Ø Einsatz" value={fmt(s.avgBet ?? 0)} />
        <Tile label="Glückssträhne" value={`${s.longestWin}×`} sub="in Folge gewonnen" good />
        <Tile label="Pechsträhne" value={`${s.longestLoss}×`} sub="in Folge verloren" bad />
        <Tile label="Bonusrunden" value={s.bonusRounds} sub={`${s.freeSpins} Freispiele`} />
      </div>

      {/* Wann aufhören? */}
      {s.timeline.length > 1 && (
        <Card title="Wann hättest du aufhören sollen?" sub={missed > 0 ? `Beim Höchststand (${time(peak.at)}) warst du bei ${signed(peak.net)}. Seitdem ${signed(-missed)} verzockt.` : 'Du bist gerade auf deinem Höchststand – jetzt aufhören wäre perfekt 😏'}>
          <Timeline points={s.timeline} peak={peak} />
        </Card>
      )}

      {/* Pro Spiel */}
      <Card title="Gewinne & Verluste pro Spiel" sub={worst && worst[1].net < 0 ? `Größtes Coin-Grab: ${GAME[worst[0]]?.name ?? worst[0]} (${signed(worst[1].net)})` : undefined}>
        <div className="flex flex-col gap-2.5">
          {games.map(([k, g]) => (
            <div key={k}>
              <div className="flex items-center gap-2 text-sm">
                <span>{GAME[k]?.icon}</span>
                <span className="flex-1 font-bold truncate">{GAME[k]?.name ?? k}</span>
                <span className={`font-mono font-black ${g.net >= 0 ? 'text-win' : 'text-loss'}`}>{signed(g.net)}</span>
              </div>
              <div className="relative h-2.5 mt-1 rounded-full bg-white/8">
                <div className="absolute top-0 bottom-0 left-1/2 w-px bg-white/30" />
                <motion.div initial={{ width: 0 }} animate={{ width: `${(Math.abs(g.net) / maxAbs) * 50}%` }}
                  className={`absolute top-0 bottom-0 rounded-full ${g.net >= 0 ? 'left-1/2 bg-win' : 'right-1/2 bg-loss'}`} />
              </div>
              <div className="text-[11px] text-muted mt-0.5">{g.plays}× gespielt · {Math.round((g.wins / g.plays) * 100)}% Treffer · bester Gewinn {fmt(g.best)}</div>
            </div>
          ))}
        </div>
        {best && best[1].net > 0 && <div className="text-xs text-win font-bold mt-3">💚 Dein Glücksspiel: {GAME[best[0]]?.name}</div>}
      </Card>

      {/* Highlights */}
      <div className="grid grid-cols-2 gap-2">
        {s.biggestWin && <Highlight icon="💰" title="Größter Gewinn" value={`+${fmt(s.biggestWin.payout)}`}
          sub={`${GAME[s.biggestWin.game]?.name} · ${Math.round(s.biggestWin.payout / Math.max(1, s.biggestWin.bet))}× Einsatz · ${day(s.biggestWin.at)}`} />}
        {s.biggestLoss && <Highlight icon="💸" title="Teuerster Fehlgriff" value={`−${fmt(s.biggestLoss.bet)}`} sub={`${GAME[s.biggestLoss.game]?.name} · ${day(s.biggestLoss.at)}`} />}
        {s.bestDay && <Highlight icon="📈" title="Bester Tag" value={signed(s.bestDay.net)} sub={day(s.bestDay.day)} />}
        {s.worstDay && <Highlight icon="📉" title="Schwärzester Tag" value={signed(s.worstDay.net)} sub={day(s.worstDay.day)} />}
        {s.luckyNumber && <Highlight icon="🔴" title="Roulette-Glückszahl" value={String(s.luckyNumber.n)} sub={`${s.luckyNumber.hits}× gefallen`} />}
        <Highlight icon="7️⃣" title="Jackpots 777" value={String(s.jackpots)} sub="beim Bandit" />
      </div>

      {/* Was hätte man kaufen können */}
      <Card title={s.net < 0 ? 'Was du dir davon hättest kaufen können' : 'Was du dir vom Gewinn leisten kannst'}
        sub={s.net < 0 ? `${fmt(loss)} Coins weg – das wären gewesen:` : `${fmt(s.net)} Coins Plus – das ist drin:`}>
        <div className="flex flex-col gap-2">
          {affordable.map((it) => (
            <div key={it.id} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2">
              <span className="text-lg">{it.kind === 'cup' ? '🥤' : it.kind === 'dice' ? '🎲' : it.kind === 'bg' ? '🖼️' : '🎨'}</span>
              <span className="flex-1 font-bold">{it.name}</span>
              <span className="flex items-center gap-1 font-mono text-gold font-black"><CoinIcon size={14} />{fmt(it.price)}</span>
            </div>
          ))}
          {affordable.length === 0 && <div className="text-sm text-muted">Noch nichts aus dem Shop – aber:</div>}
          <div className="grid grid-cols-3 gap-2 mt-1 text-center">
            <Fun n={Math.abs(s.net) / 90} label="Kniffel-Siege" />
            <Fun n={Math.abs(s.net) / 150} label="Tage Glücksrad" />
            <Fun n={Math.abs(s.net) / 200} label="Level-Ups (L2)" />
          </div>
        </div>
      </Card>

      {/* Coin-Quellen */}
      {sources.length > 0 && (
        <Card title="Woher deine Coins kommen" sub="Alle Ein- und Ausgänge seit Start (ohne Startguthaben und Admin-Geschenke)">
          <div className="flex flex-col gap-2">
            {sources.map(([k, v]) => (
              <div key={k} className="flex items-center gap-2 text-sm">
                <span className="w-32 truncate font-semibold">{SRC[k] ?? k}</span>
                <div className="flex-1 h-2 rounded-full bg-white/8 overflow-hidden">
                  <motion.div initial={{ width: 0 }} animate={{ width: `${(Math.abs(v) / srcMax) * 100}%` }} className={`h-full rounded-full ${v >= 0 ? 'bg-hertha-light' : 'bg-loss'}`} />
                </div>
                <span className={`w-16 text-right font-mono font-bold ${v < 0 ? 'text-loss' : ''}`}>{signed(v)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <p className="text-[11px] text-muted text-center px-6">Langfristig gewinnt immer die Bank – die Spiele zahlen im Schnitt 93–97 % zurück.</p>
    </div>
  )
}

function Timeline({ points, peak }: { points: [number, number][]; peak: { net: number; n: number } }) {
  const [sel, setSel] = useState<number | null>(null)
  const W = 320, Hh = 140, P = 8
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const lo = Math.min(0, ...ys), hi = Math.max(0, ...ys)
  const x = (v: number) => P + ((v - minX) / Math.max(1, maxX - minX)) * (W - 2 * P)
  const y = (v: number) => Hh - P - ((v - lo) / Math.max(1, hi - lo)) * (Hh - 2 * P)
  const d = points.map(([a, b], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)},${y(b).toFixed(1)}`).join(' ')
  const sp = sel !== null ? points[sel] : null
  return (
    <div>
      <div className="h-5 text-xs font-bold text-muted">{sp ? `Nach Spiel ${sp[0]}: ${signed(sp[1])}` : 'Kurve = Bilanz nach jedem Spiel · ★ = Höchststand'}</div>
      <svg viewBox={`0 0 ${W} ${Hh}`} className="w-full h-auto touch-none"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
          const px = ((e.clientX - r.left) / r.width) * W
          let best = 0
          points.forEach((p, i) => { if (Math.abs(x(p[0]) - px) < Math.abs(x(points[best][0]) - px)) best = i })
          setSel(best)
        }}
        onPointerLeave={() => setSel(null)}>
        <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.35)" strokeDasharray="4 4" />
        <path d={d} fill="none" stroke="#2b8cff" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <text x={x(peak.n)} y={y(peak.net) - 6} textAnchor="middle" fontSize="14" fill="#ffc83d">★</text>
        {sp && (
          <>
            <line x1={x(sp[0])} x2={x(sp[0])} y1={0} y2={Hh} stroke="rgba(255,255,255,.3)" />
            <circle cx={x(sp[0])} cy={y(sp[1])} r="5" fill="#2b8cff" stroke="#001127" strokeWidth="2" />
          </>
        )}
      </svg>
    </div>
  )
}

function Tile({ label, value, sub, good, bad }: { label: string; value: ReactNode; sub?: string; good?: boolean; bad?: boolean }) {
  return (
    <div className="glass rounded-2xl p-3">
      <div className="text-[11px] text-muted font-semibold">{label}</div>
      <div className={`font-mono font-black text-2xl leading-tight ${good ? 'text-win' : bad ? 'text-loss' : ''}`}>{value}</div>
      {sub && <div className="text-[10px] text-muted leading-tight">{sub}</div>}
    </div>
  )
}
function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="glass rounded-3xl p-4">
      <div className="font-black text-lg leading-tight">{title}</div>
      {sub && <div className="text-xs text-muted mb-3 mt-0.5">{sub}</div>}
      <div className={sub ? '' : 'mt-2'}>{children}</div>
    </section>
  )
}
function Highlight({ icon, title, value, sub }: { icon: string; title: string; value: string; sub: string }) {
  return (
    <div className="glass rounded-2xl p-3">
      <div className="text-[11px] text-muted font-semibold">{icon} {title}</div>
      <div className="font-mono font-black text-xl">{value}</div>
      <div className="text-[10px] text-muted leading-tight">{sub}</div>
    </div>
  )
}
function Fun({ n, label }: { n: number; label: string }) {
  return (
    <div className="rounded-xl bg-white/5 py-2">
      <div className="font-mono font-black text-lg">{n >= 10 ? Math.round(n) : n.toFixed(1).replace('.', ',')}</div>
      <div className="text-[10px] text-muted leading-tight">{label}</div>
    </div>
  )
}
