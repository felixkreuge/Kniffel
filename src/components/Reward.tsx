import { useState } from 'react'
import { motion } from 'framer-motion'
import { fmt } from '../lib/levels'
import R from '../lib/rewards.json'
import { CoinIcon, CoinPill } from './Coins'
import { Sheet } from './ui'

export interface RewardPart { k: string; n: number; x?: number }
export interface RewardInfo { coins: number; xp: number; levelUp?: number | null; levelBonus?: number; parts?: RewardPart[]; pot?: number }
const LABEL: Record<string, string> = {
  play: '🎲 Mitgespielt', points: '📝 Punkte (je 10 = 1 Coin)', win: '🏆 Sieg', draw: '🤝 Unentschieden', forfeit: '🏳️ Gegner gibt auf',
  kniffel: '🎯 Kniffel', kniffel6: '🎯 6er-Kniffel', kniffel5: '✋ 5 Gleiche', upper: '⬆️ Bonus oben geschafft', full: '✨ Nichts gestrichen',
}

/** Abrechnung nach dem Spiel: jede Coin-Quelle einzeln, unten die Summe */
export function RewardCard({ r, parts = r.parts }: { r: RewardInfo; parts?: RewardPart[] }) {
  const [info, setInfo] = useState(false)
  const rows = (parts ?? []).filter((p) => p.n > 0).map((p) => ({ l: (LABEL[p.k] ?? p.k) + ((p.x ?? 1) > 1 ? ` ×${p.x}` : ''), n: p.n }))
  if (r.pot) rows.push({ l: '💰 Pott', n: r.pot })
  if (r.levelUp && r.levelBonus) rows.push({ l: `⭐ Level ${r.levelUp} erreicht`, n: r.levelBonus })
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="mt-4 rounded-2xl bg-white/5 px-4 py-3 text-left" data-testid="reward">
      {rows.map((x, i) => (
        <motion.div key={x.l} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5 + i * 0.12 }} className="flex justify-between text-sm py-0.5">
          <span className="text-muted font-semibold">{x.l}</span><span className="font-mono font-black">+{fmt(x.n)}</span>
        </motion.div>
      ))}
      <div className={`flex items-center justify-between ${rows.length ? 'border-t border-white/15 mt-2 pt-2' : ''}`}>
        <span className="flex items-center gap-1.5 text-2xl font-black text-gold"><CoinIcon size={22} />+{fmt(r.coins + (r.pot ?? 0) + (r.levelBonus ?? 0))}</span>
        <span className="text-lg font-black text-cyan">+{fmt(r.xp)} XP</span>
      </div>
      <button type="button" onClick={() => setInfo(true)} data-testid="coin-info" className="w-full h-10 -mb-2 text-xs font-bold text-muted underline underline-offset-4">So gibt’s Coins</button>
      <CoinInfo open={info} onClose={() => setInfo(false)} />
    </motion.div>
  )
}

/** Coin-Anzeige, die beim Antippen erklärt, woher Coins kommen */
export function CoinInfoPill({ value }: { value: number }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="So gibt’s Coins" data-testid="coin-pill" className="flex items-center gap-1.5"><CoinPill value={value} /><span className="w-6 h-6 rounded-full bg-white/10 grid place-items-center text-xs font-black">?</span></button>
      <CoinInfo open={open} onClose={() => setOpen(false)} />
    </>
  )
}

const a = R.classic, b = R.six
const ROWS: [string, string | number, string | number][] = [
  ['Mitgespielt', a.play, b.play], ['Je 10 Punkte', 1, 1], ['Sieg', a.win, b.win], ['Sieg: je Gegner ab dem 2.', a.more, b.more], ['Unentschieden', a.draw, b.draw],
  ['Gegen Kalle 🤖: mitgespielt', a.botPlay, b.botPlay], ['Gegen Kalle 🤖: Sieg', a.botWin, b.botWin],
  ['Kniffel (jeder zählt)', a.kniffel, '–'], ['6er-Kniffel', '–', b.kniffel], ['5 Gleiche', '–', b.kniffel5], ['Bonus oben geschafft', a.upper, b.upper], ['Nichts gestrichen', a.full, b.full],
]
export function CoinInfo({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="So gibt’s Coins">
      <div className="grid grid-cols-[1fr_auto_auto] gap-x-5 text-sm text-left" data-testid="coin-rules">
        <span className="font-black pb-1">🎲 Kniffel</span><span className="font-black text-right text-cyan">5er</span><span className="font-black text-right text-gold">6er</span>
        {ROWS.map(([l, x, y]) => [
          <span key={l} className="py-1 border-t border-white/10">{l}</span>,
          ...[x, y].map((v, i) => <span key={l + i} className="py-1 border-t border-white/10 font-mono font-black text-right">{typeof v === 'number' ? `+${v}` : v}</span>),
        ])}
      </div>
      <div className="text-xs text-muted mt-2 text-left">Solo zählen nur Punkte und Boni, ohne „Mitgespielt“ und Sieg. Beim Weitergeben am Handy (Pass & Play) gibt’s keine Coins.</div>
      <div className="flex flex-col gap-2 mt-4 text-sm text-left">
        <div><b>🃏 Spielesaal</b><div className="text-muted">Sieg +40, je Gegner ab dem 2. noch +15. Verloren +10. Gegen Bots: Sieg +20, verloren +5 (Poker um Einsatz: nur der Pott). Der Pott geht extra an den Sieger.</div></div>
        <div><b>⭐ Neues Level</b><div className="text-muted">100 × Level, also Level 5 = +500.</div></div>
        <div><b>🎡 Tagesrad</b><div className="text-muted">Einmal am Tag gratis drehen, im Casino.</div></div>
        <div><b>🏆 Jackpot</b><div className="text-muted">Startet bei 0 und wächst mit dem, was alle im Casino verlieren, bis höchstens 5.000. Jeder Einsatz kann ihn knacken, mehr Einsatz = mehr Chance. Jeder kann ihn höchstens einmal am Tag gewinnen.</div></div>
      </div>
    </Sheet>
  )
}
