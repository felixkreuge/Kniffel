import { ReactNode, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Die, Face } from './Die'
import { Cup } from './Cup'
import { Sheet } from './ui'
import { DiceStyle } from '../lib/cosmetics'
import {
  Category, HINTS, LABELS, Rules, Scores, UPPER, UPPER_BONUS_THRESHOLD,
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
  level?: number
  online?: boolean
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
  onChat?: () => void
}

const LOWER_GRID: Category[] = ['threeKind', 'fourKind', 'fullHouse', 'smallStraight', 'largeStraight', 'chance']
const AVATAR_BG = ['from-hertha-light to-hertha', 'from-[#ff4d6d] to-[#a4133c]', 'from-[#ffc83d] to-[#c77d00]', 'from-[#39ff88] to-[#0a8f45]']

/** Eigene Symbole für die unteren Felder */
function CatIcon({ cat, dice }: { cat: Category; dice: DiceStyle }) {
  const up = UPPER.indexOf(cat)
  if (up >= 0) return <div className="relative w-7 h-7"><Face value={up + 1} style={dice} size={28} /></div>
  const cls = 'w-7 h-7'
  switch (cat) {
    case 'threeKind': return <span className="font-black text-[17px] italic">3×</span>
    case 'fourKind': return <span className="font-black text-[17px] italic">4×</span>
    case 'kniffel': return <span className="font-black text-[19px] italic text-gold">5×</span>
    case 'chance': return <span className="font-black text-[20px]">Σ</span>
    case 'fullHouse':
      return (
        <svg viewBox="0 0 28 28" className={cls} aria-hidden>
          <path d="M4 13 L14 5 L24 13 V23 H4 Z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
          <rect x="11" y="15" width="6" height="8" rx="1" fill="currentColor" />
        </svg>
      )
    case 'smallStraight':
    case 'largeStraight': {
      const n = cat === 'smallStraight' ? 4 : 5
      return (
        <svg viewBox="0 0 28 28" className={cls} aria-hidden>
          {Array.from({ length: n }, (_, i) => {
            const w = 22 / n
            const h = 6 + (i * 16) / (n - 1)
            return <rect key={i} x={3 + i * w} y={24 - h} width={w - 1.6} height={h} rx="1" fill="currentColor" />
          })}
        </svg>
      )
    }
  }
  return null
}

export function GameView(p: Props) {
  const current = p.players.find((x) => x.id === p.currentId) ?? p.players[0]
  const [viewId, setViewId] = useState<string | null>(null)
  const viewed = p.players.find((x) => x.id === viewId) ?? current
  const [sel, setSel] = useState<Category | null>(null)
  const [bigKniffel, setBigKniffel] = useState(false)
  const [help, setHelp] = useState(false)
  const lastCelebrated = useRef(-1)
  const kniffelTimer = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => setSel(null), [p.rollKey, p.currentId])
  useEffect(() => setViewId(null), [p.currentId]) // Ansicht folgt dem aktiven Spieler

  useEffect(() => {
    if (!p.rolling && p.rollNo > 0 && isKniffel(p.dice) && lastCelebrated.current !== p.rollKey) {
      lastCelebrated.current = p.rollKey
      fx.kniffel()
      setBigKniffel(true)
      // Timer bewusst NICHT im Cleanup löschen – sonst bleibt das Overlay bei Re-Render hängen
      clearTimeout(kniffelTimer.current)
      kniffelTimer.current = setTimeout(() => setBigKniffel(false), 1700)
    }
  }, [p.rolling, p.rollNo, p.dice, p.rollKey])
  useEffect(() => () => clearTimeout(kniffelTimer.current), [])
  // Overlay weg, sobald neu gewürfelt oder der Spieler wechselt
  useEffect(() => { if (p.rolling) setBigKniffel(false) }, [p.rolling])

  // Becher-Animation: scoop = Würfel einsammeln + schütteln, pour = auskippen
  const [phase, setPhase] = useState<'idle' | 'scoop' | 'pour'>('idle')
  const rollStartKey = useRef(p.rollKey)
  useEffect(() => {
    if (p.rolling) { rollStartKey.current = p.rollKey; setPhase('scoop') }
    else setPhase('idle')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.rolling])
  useEffect(() => {
    if (p.rolling && p.rollKey !== rollStartKey.current) setPhase('pour')
  }, [p.rollKey, p.rolling])

  const isCurView = viewed.id === current.id
  const pots = isCurView && p.rollNo > 0 && !p.rolling ? potentials(p.dice, current.scores, p.rules) : {}
  const extra = p.rollNo > 0 ? extraBonusFor(p.dice, current.scores, p.rules) : 0
  const rollsLeft = 3 - p.rollNo
  const canRoll = p.canAct && !p.rolling && rollsLeft > 0 && !(p.rollNo > 0 && p.held.every(Boolean))
  const canScore = p.canAct && !p.rolling && p.rollNo > 0

  useShake(() => { if (canRoll) p.onRoll() }, canRoll)

  const pick = (c: Category) => {
    if (!canScore || !isCurView || current.scores[c] !== undefined) return
    if (sel === c) { p.onScore(c); setSel(null) } else { setSel(c); fx.hold() }
  }

  const tile = (c: Category, wide = false) => {
    const v = viewed.scores[c]
    const pot = pots[c]
    const selectable = canScore && isCurView && v === undefined
    const isSel = sel === c && isCurView
    const filled = v !== undefined
    return (
      <motion.button
        key={c}
        type="button"
        whileTap={selectable ? { scale: 0.94 } : undefined}
        data-testid={selectable ? `cat-${c}` : undefined}
        aria-label={`${LABELS[c]}${filled ? `: ${v}` : pot !== undefined ? `, möglich ${pot}` : ''}`}
        disabled={!selectable}
        onClick={() => pick(c)}
        className={`relative flex items-stretch h-[46px] rounded-[14px] p-[3px] transition-colors
          ${wide ? 'w-[46%] mx-auto' : ''}
          ${isSel ? 'bg-gold shadow-[0_0_24px_rgba(255,200,61,.6)]' : filled ? 'bg-white/10' : 'bg-hertha-light/35'}
          ${selectable && pot && pot > 0 && !isSel ? 'ring-1 ring-cyan/70' : ''}`}
      >
        <span className={`w-[42px] shrink-0 grid place-items-center rounded-[11px] ${isSel ? 'text-night' : filled ? 'text-white/45' : 'text-white'}`}>
          <CatIcon cat={c} dice={viewed.dice} />
        </span>
        <span
          className={`flex-1 grid place-items-center rounded-[11px] font-mono text-[19px] font-bold
            ${isSel ? 'bg-night/85 text-gold' : filled ? 'bg-navy/70 text-white' : 'bg-navy/80'}`}
        >
          {filled ? (
            <span className={v === 0 ? 'text-white/35' : ''}>{v}</span>
          ) : pot !== undefined ? (
            <motion.span
              key={`${p.rollKey}-${pot}`}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={pot > 0 ? (isSel ? 'text-gold' : 'text-cyan text-glow') : 'text-white/30'}
            >
              {pot}
            </motion.span>
          ) : null}
        </span>
      </motion.button>
    )
  }

  const t = totals(viewed.scores, viewed.bonus)
  const showDice = p.rollNo > 0

  return (
    <div
      className="h-dvh max-w-md mx-auto flex flex-col overflow-hidden"
      data-testid="table"
      data-rollno={p.rollNo}
      data-busy={(p.busy ?? p.rolling) ? '1' : '0'}
      data-turn={p.canAct ? '1' : '0'}
    >
      {p.top}
      <div className="relative px-3 h-0">
        <div className="absolute inset-x-3 -top-1 z-10">{p.banner}</div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 pt-1 pb-2 flex flex-col">
        {!isCurView && (
          <div className="text-center text-[11px] font-bold text-muted mb-1">Blatt von {viewed.name}</div>
        )}
        {/* Oberer Teil */}
        <div className="grid grid-cols-3 gap-2">{UPPER.map((c) => tile(c))}</div>
        <div className="flex items-center gap-2 my-2 px-1 text-[11px] font-bold text-muted">
          <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <motion.div animate={{ width: `${Math.min(100, (t.upper / UPPER_BONUS_THRESHOLD) * 100)}%` }} className={`h-full rounded-full ${t.bonus ? 'bg-win' : 'bg-hertha-light'}`} />
          </div>
          <span className={t.bonus ? 'text-win' : ''}>{t.bonus ? 'Bonus +35 ✓' : `${t.upper}/63 für Bonus`}</span>
        </div>
        {/* Unterer Teil */}
        <div className="grid grid-cols-3 gap-2">{LOWER_GRID.map((c) => tile(c))}</div>
        <div className="mt-2 flex">{tile('kniffel', true)}</div>

        {/* Würfelschale */}
        <div className="relative mt-3">
          <div className="mx-auto w-full rounded-[22px] bg-hertha-light/25 border border-white/10 p-2 flex justify-between gap-1" data-testid="dice">
            {p.dice.map((v, i) => (
              <div key={i} className="relative w-[56px] h-[56px] shrink-0">
                <div className="absolute inset-0 rounded-[14px] bg-navy/70 border border-white/5" />
                <motion.div
                  className="absolute inset-0"
                  animate={
                    (phase === 'scoop' && !p.held[i]) || (!showDice && phase !== 'pour')
                      ? { opacity: 0, scale: 0.3, y: -70, x: (2 - i) * 34, rotate: (i - 2) * 25 } // in den Becher
                      : p.held[i] && showDice
                        ? { opacity: 1, scale: 0.92, y: -6, x: 0, rotate: 0 }
                        : { opacity: 1, scale: 1, y: 0, x: 0, rotate: 0 }
                  }
                  transition={
                    phase === 'scoop'
                      ? { duration: 0.28, delay: i * 0.035, ease: 'easeIn' }
                      : phase === 'pour'
                        ? { type: 'spring', stiffness: 240, damping: 14, delay: 0.1 + i * 0.06 }
                        : { type: 'spring', stiffness: 300, damping: 22 }
                  }
                >
                  <Die
                    value={v || 1}
                    style={current.dice}
                    size={56}
                    rollKey={p.rollKey}
                    held={p.held[i]}
                    onClick={() => { if (p.canAct && p.rollNo > 0 && p.rollNo < 3 && !p.rolling) p.onToggleHold(i) }}
                  />
                </motion.div>
                {p.held[i] && showDice && (
                  <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 text-[8.5px] font-black tracking-wider bg-white text-hertha rounded-full px-1.5 py-[1px] pointer-events-none">
                    HALTEN
                  </span>
                )}
              </div>
            ))}
          </div>
          <button type="button" aria-label="Regeln" onClick={() => setHelp(true)} className="absolute -top-3 -right-1 w-8 h-8 rounded-full bg-night border-2 border-white/40 font-black text-sm">?</button>
          {/* Becher schwingt rein, schüttelt, kippt aus und fliegt raus */}
          <AnimatePresence>
            {phase !== 'idle' && (
              <motion.div
                key="cup"
                data-testid="roll-cup"
                className="absolute left-1/2 -top-[92px] z-20 pointer-events-none"
                style={{ marginLeft: -48, transformOrigin: '50% 70%' }}
                initial={{ x: 260, y: 30, rotate: 55, opacity: 0 }}
                animate={
                  phase === 'scoop'
                    ? { x: 0, y: 0, rotate: 0, opacity: 1 }
                    : { x: -30, y: 46, rotate: -125, opacity: 1 }
                }
                exit={{ x: -280, y: -30, rotate: -210, opacity: 0, transition: { duration: 0.45, ease: 'easeIn' } }}
                transition={phase === 'scoop' ? { type: 'spring', stiffness: 210, damping: 17 } : { duration: 0.3, ease: 'easeOut' }}
              >
                <div className={phase === 'scoop' ? 'cup-shaking' : ''}>
                  <Cup id={current.cup} size={96} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Summen + Würfeln */}
        <div className="mt-3 flex gap-3 items-stretch">
          <div className="flex-1 flex flex-col justify-between py-1 pl-1">
            <div>
              <div className="text-[12px] text-muted font-semibold leading-none">Oberer Teil</div>
              <div className="font-mono text-xl font-bold">{t.upper}</div>
            </div>
            <div>
              <div className="text-[12px] text-muted font-semibold leading-none">Bonus</div>
              <div className={`font-mono text-xl font-bold ${t.bonus ? 'text-win' : ''}`}>{t.bonus + viewed.bonus}</div>
            </div>
            <div>
              <div className="text-[12px] text-muted font-semibold leading-none">Gesamt</div>
              <motion.div key={t.total} initial={{ scale: 1.25 }} animate={{ scale: 1 }} className="font-mono text-[34px] leading-none font-black origin-left">{t.total}</motion.div>
            </div>
          </div>

          {sel && isCurView ? (
            <motion.button
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              whileTap={{ scale: 0.95 }}
              type="button"
              data-testid="confirm-score"
              onClick={() => { p.onScore(sel); setSel(null) }}
              className="w-[58%] rounded-[24px] btn-gold font-black flex flex-col items-center justify-center gap-1 px-2"
            >
              <span className="text-[13px] opacity-70">{LABELS[sel]}</span>
              <span className="text-4xl font-mono leading-none">{(pots[sel] ?? 0) + extra}</span>
              <span className="text-lg">Eintragen ✓</span>
            </motion.button>
          ) : (
            <motion.button
              whileTap={canRoll ? { scale: 0.95 } : undefined}
              type="button"
              data-testid="roll"
              disabled={!canRoll}
              onClick={p.onRoll}
              className={`w-[58%] rounded-[24px] flex flex-col items-center justify-center gap-1 py-2 transition-colors
                ${canRoll ? 'btn-primary' : 'bg-white/10'}`}
            >
              <div className="flex gap-1 items-end h-[58px]">
                {[0, 1, 2].map((i) => {
                  const avail = i < rollsLeft
                  const shaking = p.rolling && i === rollsLeft - 1
                  return (
                    <div key={i} className={`transition-opacity ${avail || shaking ? '' : 'opacity-20 grayscale'}`}>
                      <Cup id={current.cup} size={36} />
                    </div>
                  )
                })}
              </div>
              <span className={`font-black text-lg tracking-wide ${canRoll ? 'text-white' : 'text-muted'}`}>
                {!p.canAct ? (p.waitingText ?? 'Warte…') : p.rolling ? 'Rollt…' : rollsLeft === 0 || p.held.every(Boolean) && p.rollNo > 0 ? 'Feld wählen' : 'WÜRFELN'}
              </span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Spieler */}
      <div className="px-3 pb-safe pt-2 flex items-center gap-2 border-t border-white/10 bg-night/40 backdrop-blur">
        {p.players.map((pl, i) => {
          const active = pl.id === p.currentId
          const viewing = pl.id === viewed.id
          return (
            <button
              key={pl.id}
              type="button"
              onClick={() => setViewId(pl.id)}
              className={`flex items-center gap-2 rounded-full pr-3 p-1 min-w-0 transition-colors ${viewing ? 'bg-white/12' : ''}`}
              aria-label={`Blatt von ${pl.name}`}
            >
              <span className={`relative w-11 h-11 shrink-0 rounded-full bg-gradient-to-br ${AVATAR_BG[i % 4]} grid place-items-center font-black text-lg ${active ? 'ring-[3px] ring-cyan pulse-ring' : 'ring-2 ring-white/20'}`}>
                {pl.name[0]?.toUpperCase()}
                {pl.level !== undefined && (
                  <span className="absolute -bottom-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-gold text-night text-[10px] font-black grid place-items-center">{pl.level}</span>
                )}
                {pl.online !== undefined && (
                  <span className={`absolute -top-0.5 -left-0.5 w-3 h-3 rounded-full border-2 border-night ${pl.online ? 'bg-win' : 'bg-white/30'}`} />
                )}
              </span>
              <span className="min-w-0 text-left">
                <span className="block text-[11px] text-muted font-semibold truncate max-w-[80px]">{pl.name}</span>
                <span className="block font-mono font-black text-lg leading-none" data-testid={`total-${pl.id}`}>{totals(pl.scores, pl.bonus).total}</span>
              </span>
            </button>
          )
        })}
        <div className="flex-1" />
        <span className="text-[11px] font-bold text-muted whitespace-nowrap">Runde {Math.min(p.round, 13)}/13</span>
        {p.onChat && (
          <button type="button" aria-label="Reaktion senden" onClick={p.onChat} className="w-11 h-11 rounded-full glass grid place-items-center text-xl">💬</button>
        )}
      </div>

      <Sheet open={help} onClose={() => setHelp(false)} title="So geht’s">
        <div className="text-sm text-muted mb-3">
          Bis zu 3× würfeln. Würfel antippen = halten. Feld antippen = auswählen, nochmal tippen oder gelben Button = eintragen.
          Oben ab 63 Punkten gibt’s +35 Bonus.{p.rules.extraBonus && ' Jeder weitere Kniffel: +100.'}{p.rules.joker && ' Joker: weiterer Kniffel zählt als Full House/Straße.'}
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {([...UPPER, ...LOWER_GRID, 'kniffel'] as Category[]).map((c) => (
            <div key={c} className="flex items-center gap-3 glass rounded-xl px-3 py-1.5">
              <span className="w-8 grid place-items-center"><CatIcon cat={c} dice={current.dice} /></span>
              <span className="font-bold flex-1">{LABELS[c]}</span>
              <span className="text-xs text-muted">{HINTS[c]}</span>
            </div>
          ))}
        </div>
      </Sheet>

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
