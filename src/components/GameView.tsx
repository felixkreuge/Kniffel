import { ReactNode, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Die } from './Die'
import { Cup } from './Cup'
import { DiceStyle } from '../lib/cosmetics'
import {
  Category, LABELS, HINTS, LOWER, Rules, Scores, UPPER, UPPER_BONUS_THRESHOLD,
  extraBonusFor, isKniffel, potentials, totals,
} from '../lib/scoring'
import { fx } from '../lib/fx'
import { useShake } from '../lib/useShake'

export interface PlayerView {
  id: string
  name: string
  scores: Scores
  bonus: number
  dice: DiceStyle
  cup: string
  tag?: string
}

interface Props {
  players: PlayerView[]
  currentId: string | null
  /** Darf der Nutzer an diesem Gerät gerade handeln? */
  canAct: boolean
  dice: number[]
  held: boolean[]
  rollNo: number
  rollKey: number
  rolling: boolean
  /** Zug wird gerade zum Server geschickt */
  busy?: boolean
  rules: Rules
  round: number
  onToggleHold: (i: number) => void
  onRoll: () => void
  onScore: (c: Category) => void
  top: ReactNode
  banner?: ReactNode
  waitingText?: string
}

export function GameView(p: Props) {
  const current = p.players.find((x) => x.id === p.currentId) ?? p.players[0]
  const [sel, setSel] = useState<Category | null>(null)
  const [bigKniffel, setBigKniffel] = useState(false)
  const lastCelebrated = useRef(-1)
  const sheetRef = useRef<HTMLDivElement>(null)

  useEffect(() => setSel(null), [p.rollKey, p.currentId])

  // Kniffel feiern, sobald die Würfel liegen
  useEffect(() => {
    if (!p.rolling && p.rollNo > 0 && isKniffel(p.dice) && lastCelebrated.current !== p.rollKey) {
      lastCelebrated.current = p.rollKey
      fx.kniffel()
      setBigKniffel(true)
      const t = setTimeout(() => setBigKniffel(false), 1700)
      return () => clearTimeout(t)
    }
  }, [p.rolling, p.rollNo, p.dice, p.rollKey])

  const pots = p.rollNo > 0 && !p.rolling ? potentials(p.dice, current.scores, p.rules) : {}
  const extra = p.rollNo > 0 ? extraBonusFor(p.dice, current.scores, p.rules) : 0
  const rollsLeft = 3 - p.rollNo
  const canRoll = p.canAct && !p.rolling && rollsLeft > 0 && !(p.rollNo > 0 && p.held.every(Boolean))
  const canScore = p.canAct && !p.rolling && p.rollNo > 0

  useShake(() => { if (canRoll) p.onRoll() }, canRoll)

  const pick = (c: Category) => {
    if (!canScore || current.scores[c] !== undefined) return
    if (sel === c) { p.onScore(c); setSel(null) } else { setSel(c); fx.hold() }
  }

  const row = (c: Category) => (
    <div key={c} className="flex items-stretch border-b border-white/5 last:border-0">
      <div className="flex-1 min-w-0 py-1.5 pl-3 pr-1">
        <div className="text-[15px] font-semibold leading-tight truncate">{LABELS[c]}</div>
        <div className="text-[10.5px] text-muted leading-tight truncate">{HINTS[c]}</div>
      </div>
      {p.players.map((pl) => {
        const v = pl.scores[c]
        const isCur = pl.id === current.id
        const pot = isCur ? pots[c] : undefined
        const selectable = isCur && canScore && v === undefined
        const isSel = isCur && sel === c
        return (
          <button
            key={pl.id}
            type="button"
            data-testid={isCur && selectable ? `cat-${c}` : undefined}
            disabled={!selectable}
            onClick={() => pick(c)}
            className={`relative w-[64px] shrink-0 grid place-items-center font-mono text-[17px] transition-colors
              ${isCur ? 'bg-white/[.04]' : ''}
              ${isSel ? '!bg-gold text-night' : ''}`}
          >
            {v !== undefined ? (
              <span className={v === 0 ? 'text-muted/60' : 'text-ink'}>{v === 0 ? '–' : v}</span>
            ) : pot !== undefined ? (
              <span className={isSel ? 'text-night font-black' : pot > 0 ? 'text-cyan font-black' : 'text-muted/50'}>{pot}</span>
            ) : null}
            {isSel && <span className="absolute -top-0.5 right-1 text-[9px] font-sans font-black">OK?</span>}
          </button>
        )
      })}
    </div>
  )

  const sumRow = (label: string, vals: (pl: PlayerView) => ReactNode, strong = false) => (
    <div className={`flex items-center ${strong ? 'bg-hertha/30' : 'bg-white/[.03]'} border-b border-white/5`}>
      <div className={`flex-1 py-1.5 pl-3 ${strong ? 'text-[15px] font-black' : 'text-[12px] text-muted font-semibold'}`}>{label}</div>
      {p.players.map((pl) => (
        <div key={pl.id} className={`w-[64px] text-center font-mono ${strong ? 'text-[18px] text-white' : 'text-[13px] text-muted'}`}>{vals(pl)}</div>
      ))}
    </div>
  )

  return (
    <div className="h-dvh flex flex-col overflow-hidden" data-testid="table" data-rollno={p.rollNo} data-busy={p.busy ?? p.rolling ? '1' : '0'} data-turn={p.canAct ? '1' : '0'}>
      {p.top}

      {/* Spieler-Leiste */}
      <div className="px-3 flex gap-2">
        {p.players.map((pl) => {
          const t = totals(pl.scores, pl.bonus)
          const active = pl.id === p.currentId
          return (
            <motion.div
              key={pl.id}
              layout
              className={`flex-1 min-w-0 rounded-2xl px-3 py-2 glass ${active ? 'ring-2 ring-cyan pulse-ring' : 'opacity-70'}`}
            >
              <div className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${active ? 'bg-cyan' : 'bg-white/30'}`} />
                <span className="truncate text-[13px] font-semibold">{pl.name}</span>
                {pl.tag && <span className="text-[10px] text-muted">{pl.tag}</span>}
              </div>
              <motion.div key={t.total} initial={{ scale: 1.3 }} animate={{ scale: 1 }} className="font-mono text-2xl font-black leading-none mt-0.5" data-testid={`total-${pl.id}`}>
                {t.total}
              </motion.div>
            </motion.div>
          )
        })}
      </div>

      {p.banner && <div className="px-3 pt-2">{p.banner}</div>}

      {/* Punktetabelle */}
      <div ref={sheetRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 py-2">
        <div className="glass rounded-2xl overflow-hidden">
          {p.players.length > 1 && (
            <div className="flex text-[11px] text-muted font-semibold bg-white/[.03] border-b border-white/5">
              <div className="flex-1 pl-3 py-1">Runde {Math.min(p.round, 13)}/13</div>
              {p.players.map((pl) => <div key={pl.id} className="w-[64px] text-center py-1 truncate px-1">{pl.name}</div>)}
            </div>
          )}
          {UPPER.map(row)}
          {sumRow('Oben', (pl) => {
            const t = totals(pl.scores)
            return <span className={t.bonus ? 'text-win' : ''}>{t.upper}<span className="text-[10px]">/{UPPER_BONUS_THRESHOLD}</span></span>
          })}
          {sumRow('Bonus (+35 ab 63)', (pl) => {
            const t = totals(pl.scores)
            return t.bonus ? <span className="text-win font-black">+35</span> : '–'
          })}
          {LOWER.map(row)}
          {p.rules.extraBonus && sumRow('Extra-Kniffel', (pl) => (pl.bonus ? <span className="text-gold font-black">+{pl.bonus}</span> : '–'))}
          {sumRow('Gesamt', (pl) => totals(pl.scores, pl.bonus).total, true)}
        </div>
        <div className="h-2" />
      </div>

      {/* Würfelbereich – Daumenzone */}
      <div className="relative px-3 pt-2 pb-safe glass rounded-t-[28px] border-b-0">
        <div className="flex justify-between items-center gap-1 px-1" data-testid="dice">
          {p.dice.map((v, i) => (
            <motion.div
              key={i}
              animate={{ y: p.held[i] && p.rollNo > 0 ? -10 : 0, scale: p.held[i] && p.rollNo > 0 ? 0.94 : 1 }}
              className="relative"
            >
              <Die
                value={v || [1, 2, 3, 4, 5][i]}
                ghost={p.rollNo === 0}
                style={current.dice}
                size={58}
                rollKey={p.rollKey}
                held={p.held[i]}
                onClick={() => { if (p.canAct && p.rollNo > 0 && p.rollNo < 3 && !p.rolling) p.onToggleHold(i) }}
              />
              {p.held[i] && p.rollNo > 0 && (
                <span className="absolute -bottom-3 left-1/2 -translate-x-1/2 text-[9px] font-black tracking-wider bg-white text-hertha rounded-full px-1.5 py-[1px]">
                  HALTEN
                </span>
              )}
            </motion.div>
          ))}
        </div>

        <div className="mt-5 flex items-center gap-3">
          <div className="shrink-0 -mb-1">
            <Cup id={current.cup} size={48} shaking={p.rolling} />
          </div>
          {sel ? (
            <motion.button
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              whileTap={{ scale: 0.96 }}
              type="button"
              data-testid="confirm-score"
              onClick={() => { p.onScore(sel); setSel(null) }}
              className="flex-1 h-16 rounded-2xl btn-gold font-black text-lg"
            >
              {LABELS[sel]} eintragen · {pots[sel] ?? 0}{extra ? ` +${extra}` : ''}
            </motion.button>
          ) : (
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              data-testid="roll"
              disabled={!canRoll}
              onClick={p.onRoll}
              className={`flex-1 h-16 rounded-2xl font-black text-xl tracking-wide flex items-center justify-center gap-3
                ${canRoll ? 'btn-primary text-white' : 'bg-white/10 text-muted'}`}
            >
              {!p.canAct ? (p.waitingText ?? 'Warte…') : p.rolling ? 'Rollt…' : rollsLeft === 0 ? 'Feld wählen ↑' : p.rollNo > 0 && p.held.every(Boolean) ? 'Feld wählen ↑' : 'WÜRFELN'}
              {p.canAct && (
                <span className="flex gap-1">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className={`w-2.5 h-2.5 rounded-full ${i < rollsLeft ? 'bg-white' : 'bg-white/20'}`} />
                  ))}
                </span>
              )}
            </motion.button>
          )}
        </div>
        {p.canAct && p.rollNo > 0 && !p.rolling && (
          <div className="text-center text-[11px] text-muted mt-2">
            {sel ? 'Nochmal tippen oder Button drücken zum Eintragen' : rollsLeft > 0 ? 'Würfel antippen = halten · Feld antippen = eintragen' : 'Tipp ein Feld in der Tabelle an'}
          </div>
        )}
      </div>

      <AnimatePresence>
        {bigKniffel && (
          <motion.div
            initial={{ opacity: 0, scale: 0.4, rotate: -12 }}
            animate={{ opacity: 1, scale: 1, rotate: -6 }}
            exit={{ opacity: 0, scale: 1.6 }}
            className="fixed inset-0 z-50 grid place-items-center pointer-events-none"
          >
            <div className="text-6xl font-black italic text-white text-glow tracking-tight drop-shadow-2xl">KNIFFEL!</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
