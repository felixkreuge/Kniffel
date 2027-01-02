import { Portrait } from './Avatar'
import { ReactNode, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Die, Face } from './Die'
import { Cup } from './Cup'
import { Sheet } from './ui'
import { DiceStyle, FELTS } from '../lib/cosmetics'
import { useGear } from '../lib/gear'
import {
  Category, Rules, Scores, UPPER,
  extraBonusFor, extraPts, isKniffel, kit, potentials, totals,
} from '../lib/scoring'
import { useSecret } from '../lib/secret'
import { kniffelParty, prepareSong } from '../lib/song'
import { fx } from '../lib/fx'
import { Group, groupsOf } from '../pages/zettel/groups'
import { ZettelTable } from '../pages/zettel/parts'
import { inFilter } from '../lib/zettel'
import { useGameFilter } from '../lib/gameFilter'
import { GameFilter } from './GameMenu'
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
  /** Trägt etwas aus der Sölden-Edition (verstecktes Extra beim Kniffel) */
  soelden?: boolean
  /** Unabhängiges Duell: Punkte verdeckt, nur Fortschritt */
  hidden?: boolean
  forfeited?: boolean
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
  /** Partie vorbei: Punktestand darf auf jeden Fall gezeigt werden */
  over?: boolean
  onToggleHold: (i: number) => void
  onRoll: () => void
  onScore: (c: Category) => void
  top: ReactNode
  banner?: ReactNode
  waitingText?: string
  onChat?: () => void
}

/** Festwerte als Erinnerung in offenen Feldern (nicht beim Würfeln, sonst sehen sie aus wie gewürfelt) */
const GHOST: Partial<Record<Category, string>> = { fullHouse: '25', smallStraight: '30', largeStraight: '40', kniffel: '50' }
const GHOST_SIX: Partial<Record<Category, string>> = { smallStraight: '15', largeStraight: '20', fullStraight: '21', under10: '40', over33: '40', kniffel5: '50', kniffel: '100+' }
const GHOST_SIX2: Partial<Record<Category, string>> = { ...GHOST_SIX, threePairs: '35', tower: '40', villa: '45' }
const GHOST_SIX3: Partial<Record<Category, string>> = { ...GHOST_SIX2, smallStraight: '30', largeStraight: '40', fullStraight: '50', fullHouse: '25', kniffel: '75' }
const ICON_SIX: Partial<Record<Category, string>> = {
  onePair: '2×', twoPairs: '2+2', threePairs: '2+2+2', fiveKind: '5×', villa: '3+3', tower: '4+2',
  smallStraight: '1–5', largeStraight: '2–6', fullStraight: '1–6', kniffel: '6×',
  under10: '<10', over33: '>33', kniffel5: '5×', superChance: 'Σ×2',
}
const ICON_SIX2: Partial<Record<Category, string>> = { ...ICON_SIX, under10: '≤10', over33: '≥33' }
const ICON_SIX5: Partial<Record<Category, string>> = { ...ICON_SIX2, smallStraight: '4er', largeStraight: '5er', fullStraight: '6er' }
const AVATAR_BG = ['from-hertha-light to-hertha', 'from-[#ff4d6d] to-[#a4133c]', 'from-[#ffc83d] to-[#c77d00]', 'from-[#39ff88] to-[#0a8f45]']

/** Eigene Symbole für die unteren Felder */
function CatIcon({ cat, dice, icons }: { cat: Category; dice: DiceStyle; icons?: Partial<Record<Category, string>> }) {
  const up = UPPER.indexOf(cat)
  if (up >= 0) return <div className="relative w-7 h-7"><Face value={up + 1} style={dice} size={28} /></div>
  const txt = icons?.[cat]
  if (txt) return <span className={`font-black italic whitespace-nowrap ${cat === 'kniffel' || cat === 'kniffel5' ? 'text-[19px] text-gold' : txt.length > 3 ? 'text-[11px] tracking-tighter' : txt.length > 2 ? 'text-[14px] tracking-tight' : 'text-[17px]'}`}>{txt}</span>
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
      // Straße in Perspektive: Asphalt, Randlinien, gestrichelter Mittelstreifen + Länge als Schild
      const big = cat === 'largeStraight'
      const top = big ? 2 : 8
      return (
        <svg viewBox="0 0 32 28" className="w-8 h-7" aria-hidden>
          <path d={`M${big ? 13.5 : 12.5} ${top} L${big ? 18.5 : 19.5} ${top} L29 27 L3 27 Z`} fill="currentColor" fillOpacity=".28" />
          <path d={`M${big ? 13.5 : 12.5} ${top} L3 27 M${big ? 18.5 : 19.5} ${top} L29 27`} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d={`M16 ${top + 1} L16 27`} stroke="currentColor" strokeWidth="2" strokeDasharray={big ? '2.6 2.4' : '2.6 2.6'} />
          <circle cx="26.5" cy="6" r="5.5" fill="currentColor" />
          <text x="26.5" y="8.4" textAnchor="middle" fontSize="7.5" fontWeight="900" fill="#001127" fontFamily="Outfit">{big ? 5 : 4}</text>
        </svg>
      )
    }
  }
  return null
}

export function GameView(p: Props) {
  const k = kit(p.rules)
  const six = p.rules.variant === 'six'
  const v2 = six && !!p.rules.v
  const ghost = six && (p.rules.v ?? 0) >= 3 ? GHOST_SIX3 : v2 ? GHOST_SIX2 : six ? GHOST_SIX : GHOST
  const icons = six && (p.rules.v ?? 0) >= 5 ? ICON_SIX5 : v2 ? ICON_SIX2 : six ? ICON_SIX : undefined
  const current = p.players.find((x) => x.id === p.currentId) ?? p.players[0]
  const [viewId, setViewId] = useState<string | null>(null)
  const viewed = p.players.find((x) => x.id === viewId) ?? current
  const [sel, setSel] = useState<Category | null>(null)
  const [bigKniffel, setBigKniffel] = useState<string | null>(null)
  const [help, setHelp] = useState(false)
  const [table, setTable] = useState(false)
  const lastCelebrated = useRef(-1)
  const kniffelTimer = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => setSel(null), [p.rollKey, p.currentId])
  useEffect(() => setViewId(null), [p.currentId]) // Ansicht folgt dem aktiven Spieler

  const tirol = p.players.some((x) => x.soelden)
  useEffect(() => { prepareSong(tirol) }, [tirol])
  useEffect(() => {
    // rollKey 0 = gerade erst geöffnet, der Kniffel lag schon da
    if (!p.rolling && p.rollNo > 0 && p.rollKey > 0 && (isKniffel(p.dice) || !!potentials(p.dice, current.scores, p.rules).kniffel5) && lastCelebrated.current !== p.rollKey) {
      lastCelebrated.current = p.rollKey
      // 6er: der Song gehört dem 6er-Kniffel, fünf Gleiche bekommen die kurze Fanfare
      const real = isKniffel(p.dice)
      if (real) kniffelParty(six, !!current.soelden); else fx.kniffel()
      setBigKniffel(real && six ? '6ER-KNIFFEL!' : 'KNIFFEL!')
      // Timer bewusst NICHT im Cleanup löschen – sonst bleibt das Overlay bei Re-Render hängen
      clearTimeout(kniffelTimer.current)
      kniffelTimer.current = setTimeout(() => setBigKniffel(null), real ? 3000 : 1700)
    }
  }, [p.rolling, p.rollNo, p.dice, p.rollKey])
  useEffect(() => () => clearTimeout(kniffelTimer.current), [])
  // Overlay weg, sobald neu gewürfelt oder der Spieler wechselt
  useEffect(() => { if (p.rolling) setBigKniffel(null) }, [p.rolling])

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

  const tile = (c: Category, g: Group, wide = false) => {
    const v = viewed.scores[c]
    const pot = pots[c]
    const selectable = canScore && isCurView && v === undefined
    const isSel = sel === c && isCurView
    const filled = v !== undefined
    const upper = UPPER.includes(c)
    const good = selectable && !!pot && !isSel
    return (
      <motion.button
        key={c}
        type="button"
        whileTap={selectable ? { scale: 0.94 } : undefined}
        data-testid={selectable ? `cat-${c}` : undefined}
        aria-label={`${k.labels[c]}${filled ? `: ${v === 0 ? 'gestrichen' : v}` : pot !== undefined ? `, möglich ${pot}` : ''}`}
        disabled={!selectable}
        onClick={() => pick(c)}
        className={`relative overflow-hidden flex items-center gap-1 ${six ? 'h-10' : 'h-full min-h-0 short:pl-2.5 short:pr-1.5'} rounded-xl pl-3.5 pr-2.5 text-left transition-colors ${wide ? 'col-span-2 short:col-span-3' : ''}
          ${isSel ? 'bg-gold text-night shadow-[0_0_24px_rgba(255,200,61,.6)]'
            : filled ? 'bg-black/40'
            : `ring-inset ${good ? 'ring-2' : 'ring-1'} ${g.id === 'kniffel' ? 'bg-gold/25 ring-gold/80' : g.open}`}`}
      >
        <span className={`absolute left-0 inset-y-0 w-1.5 ${v === 0 ? 'bg-loss/60' : g.bar}`} />
        <span className={`flex-1 min-w-0 font-bold leading-[1.1] ${filled ? (v === 0 ? 'text-white/45 line-through' : 'text-white/75') : ''} text-[15px] ${six ? '' : 'short:text-[13px] short:leading-none max-[340px]:text-[11px]'}`}>
          {upper ? <span className={filled ? 'block opacity-50' : 'block'}><CatIcon cat={c} dice={viewed.dice} /></span> : k.labels[c]}
        </span>
        {filled ? <span className={`font-mono text-xl font-black ${v === 0 ? 'text-loss' : g.text}`}>{v === 0 ? '✕' : v}</span>
          : pot !== undefined ? (
            <motion.span key={`${p.rollKey}-${pot}`} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              className={`font-mono text-xl font-black ${isSel ? '' : pot > 0 ? 'text-white text-glow' : 'text-white/35'}`}>{pot}</motion.span>
          ) : <span className="font-mono text-base font-bold text-white/50">{p.rolling ? '' : ghost[c] ?? ''}</span>}
      </motion.button>
    )
  }

  /** Punktestand bleibt geheim, bis alle fertig sind */
  const secret = useSecret(p.rules) && !p.over && p.players.length > 1
  const t = totals(viewed.scores, viewed.bonus, p.rules)
  const compact = p.players.length > 2
  const showDice = p.rollNo > 0
  const dice = p.dice.length === k.dice ? p.dice : Array<number>(k.dice).fill(0)
  const [upperGroup, ...lowerGroups] = groupsOf(p.rules)
  /** Verdeckte Mitspieler (unabhängiges Duell) kommen nicht in die Tabelle */
  const shown = p.players.filter((x) => !x.hidden)
  const felt = FELTS[useGear('felt')]
  /** 6er: nur offene Felder zeigen (⋯ oben rechts) */
  const gameFilter = useGameFilter()
  const filter = six ? gameFilter : 'all'
  const fits = (c: Category) => inFilter(filter, viewed.scores[c] !== undefined)
  const lower = lowerGroups.flatMap((g) => g.cats.filter(fits).map((c) => ({ c, g })))
  const openCount = k.cats.length - Object.keys(viewed.scores).length
  const anyHeld = showDice && p.held.some(Boolean)

  return (
    <div
      className="h-dvh max-w-md mx-auto flex flex-col overflow-hidden"
      data-testid="table"
      data-rollno={p.rollNo}
      data-busy={(p.busy ?? p.rolling) ? '1' : '0'}
      data-turn={p.canAct ? '1' : '0'}
    >
      {felt.page && <div className="fixed inset-0 -z-1 pointer-events-none" style={{ background: felt.page }} data-testid="felt" />}
      {p.top}
      <div className="relative px-3 h-0">
        <div className="absolute inset-x-3 -top-1 z-10">{p.banner}</div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 pt-1 pb-2 flex flex-col">
        {!isCurView && (
          <div className="text-center text-base font-bold text-cyan mb-1">Blatt von {viewed.name}</div>
        )}
        {/* Oberer Teil */}
        {/* 5er: Reihen teilen sich den Platz, damit alles ohne Scrollen zu sehen ist. 6er scrollt */}
        <div className={`grid grid-cols-3 gap-1.5 ${six ? '' : 'auto-rows-fr grow-[2] basis-[6px] min-h-[66px] short:min-h-[62px] max-h-[118px]'}`}>{UPPER.filter(fits).map((c) => tile(c, upperGroup))}</div>
        <div className={`sticky top-0 z-10 flex items-center gap-2 ${six ? '' : 'short:h-6 short:my-0.5'} my-1.5 px-2 h-8 shrink-0 rounded-lg bg-night text-sm font-bold text-muted`}>
          <span className="font-mono text-white">{t.upper}<span className="text-muted">/{k.threshold}</span></span>
          <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
            <motion.div animate={{ width: `${Math.min(100, (t.upper / k.threshold) * 100)}%` }} className={`h-full rounded-full ${t.bonus ? 'bg-win' : 'bg-hertha-light'}`} />
          </div>
          <span className={t.bonus ? 'text-win' : ''}>{t.bonus ? `Bonus +${k.bonus} ✓` : `noch ${Math.max(0, k.threshold - t.upper)}`}</span>
          {viewed.bonus > 0 && <span className="text-gold">Extra +{viewed.bonus}</span>}
          <span className="text-white" data-testid="open-count">· {openCount} offen</span>
        </div>
        {/* Unterer Teil: je Feldart eine Farbe */}
        <div className={`grid grid-cols-2 gap-1.5 ${six ? '' : 'auto-rows-fr grow-[4] basis-[18px] min-h-[138px] max-h-[242px] short:grid-cols-3 short:grow-[3] short:basis-[12px] short:min-h-[96px]'}`}>
          {lower.map(({ c, g }, i) => tile(c, g, six ? lower.length % 2 === 1 && i === lower.length - 1 : c === 'kniffel'))}
        </div>
        {filter === 'open' && openCount === 0 && <div className="py-10 text-center text-muted font-semibold">Nichts mehr offen 🎉</div>}
      </div>

      {/* Würfel und Knopf bleiben immer unten im Blick */}
      <div className="shrink-0 px-3 pb-2">
        {/* Würfelschale */}
        <div className="relative mt-1.5">
          <div className="relative mx-auto w-full rounded-[22px] border border-white/10 p-2" style={{ background: felt.tray }} data-testid="dice">
            {/* Reihe oben: rausgelegt */}
            <div className={`absolute inset-x-2 top-2 h-[50px] rounded-[14px] border-2 border-dashed border-gold/40 ${felt.page ? 'bg-night/55' : 'bg-gold/5'} grid place-items-center pointer-events-none`}>
              {!anyHeld && <span className="text-sm font-black text-gold/80">Rausgelegt</span>}
            </div>
            {/* Reihe unten: im Becher */}
            <div className="absolute inset-x-2 bottom-2 h-[50px] rounded-[14px] bg-navy/60 pointer-events-none" />
            <div className="relative flex justify-between gap-1">
              {dice.map((v, i) => (
                <div key={i} className="relative w-[50px] h-[108px] shrink-0">
                  <motion.div
                    className="absolute left-0 bottom-0 w-[50px] h-[50px]"
                    animate={
                      (phase === 'scoop' && !p.held[i]) || (!showDice && phase !== 'pour')
                        ? { opacity: 0, scale: 0.3, y: -10, x: ((k.dice - 1) / 2 - i) * 34, rotate: (i - 2) * 25 } // in den Becher
                        : p.held[i] && showDice
                          ? { opacity: 1, scale: 1, y: -58, x: 0, rotate: 0 } // hoch in die Raus-Reihe
                          : { opacity: 1, scale: 1, y: 0, x: 0, rotate: 0 }
                    }
                    transition={
                      phase === 'scoop'
                        ? { duration: 0.28, delay: i * 0.035, ease: 'easeIn' }
                        : phase === 'pour'
                          ? { type: 'spring', stiffness: 240, damping: 14, delay: 0.1 + i * 0.06 }
                          : { type: 'spring', stiffness: 420, damping: 24 }
                    }
                  >
                    <Die
                      value={v || 1}
                      style={current.dice}
                      size={50}
                      rollKey={p.rollKey}
                      held={p.held[i]}
                      label={`Würfel ${v}${p.held[i] ? ', rausgelegt' : ''}`}
                      onClick={() => { if (p.canAct && p.rollNo > 0 && p.rollNo < 3 && !p.rolling) p.onToggleHold(i) }}
                    />
                  </motion.div>
                </div>
              ))}
            </div>
          </div>
          <button type="button" aria-label="Regeln" onClick={() => setHelp(true)} className="absolute -top-4 -right-1 w-12 h-12 grid place-items-center"><span className="w-8 h-8 grid place-items-center rounded-full bg-night border-2 border-white/40 font-black text-base">?</span></button>
          {/* Becher schwingt rein, schüttelt, kippt aus und fliegt raus */}
          <AnimatePresence>
            {phase !== 'idle' && (
              <motion.div
                key="cup"
                data-testid="roll-cup"
                className="absolute left-1/2 top-[2px] z-20 pointer-events-none"
                style={{ marginLeft: -48, transformOrigin: '50% 70%' }}
                initial={{ x: 260, y: 30, rotate: 55, opacity: 0 }}
                animate={
                  phase === 'scoop'
                    ? { x: 0, y: 0, rotate: 0, opacity: 1 }
                    : { x: -30, y: 30, rotate: -125, opacity: 1 }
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
        <div className="mt-2 flex gap-3 items-stretch">
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
            <div className={`flex items-baseline gap-2 pl-1 ${!six && shown.length > 1 ? 'short:hidden' : ''}`}>
              <span className="text-base text-muted font-bold">Gesamt</span>
              <motion.span key={secret ? '?' : t.total} initial={{ scale: 1.25 }} animate={{ scale: 1 }} className="font-mono text-3xl leading-none font-black origin-left" data-testid="game-total">{secret ? '?' : t.total}</motion.span>
            </div>
            {shown.length > 1 && <button type="button" onClick={() => setTable(true)} data-testid="game-table" className={`h-12 rounded-2xl glass font-black text-base ${six ? '' : 'short:flex-1'}`}>Tabelle</button>}
          </div>

          {sel && isCurView ? (
            <motion.button
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              whileTap={{ scale: 0.95 }}
              type="button"
              data-testid="confirm-score"
              onClick={() => { p.onScore(sel); setSel(null) }}
              className={`w-[58%] rounded-[24px] btn-gold font-black flex flex-col items-center justify-center px-2 min-h-[92px] ${six ? '' : 'short:min-h-[52px] short:px-4 short:grid short:grid-cols-[1fr_auto] short:content-center short:text-left'}`}
            >
              <span className="text-base leading-tight">{k.labels[sel]}</span>
              <span className={`text-3xl font-mono leading-none ${six ? '' : 'short:col-start-2 short:row-start-1 short:row-span-2 short:self-center'}`}>{(pots[sel] ?? 0) + extra}</span>
              <span className="text-lg">Eintragen ✓</span>
            </motion.button>
          ) : (
            <motion.button
              whileTap={canRoll ? { scale: 0.95 } : undefined}
              type="button"
              data-testid="roll"
              disabled={!canRoll}
              onClick={p.onRoll}
              className={`w-[58%] rounded-[24px] flex flex-col items-center justify-center gap-1 py-1.5 min-h-[92px] transition-colors ${six ? '' : 'short:min-h-[52px] short:flex-row short:gap-2'}
                ${canRoll ? 'btn-primary' : 'bg-white/10'}`}
            >
              <div className={`flex gap-1 items-end h-[46px] ${six ? '' : 'short:h-auto short:scale-75 short:-mx-4'}`}>
                {[0, 1, 2].map((i) => {
                  const avail = i < rollsLeft
                  const shaking = p.rolling && i === rollsLeft - 1
                  return (
                    <div key={i} className={`transition-opacity ${avail || shaking ? '' : 'opacity-20 grayscale'}`}>
                      <Cup id={current.cup} size={32} />
                    </div>
                  )
                })}
              </div>
              <span className={`font-black text-lg tracking-wide ${six ? '' : 'short:text-base short:tracking-normal'} ${canRoll ? 'text-white' : 'text-muted'}`}>
                {!p.canAct ? (p.waitingText ?? 'Warte…') : p.rolling ? 'Rollt…' : rollsLeft === 0 || p.held.every(Boolean) && p.rollNo > 0 ? 'Feld wählen' : 'WÜRFELN'}
              </span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Spieler */}
      <div className={`px-3 pb-safe pt-2 flex items-center gap-2 border-t border-white/10 bg-night/60 ${six ? '' : 'short:pt-1 short:pb-[calc(var(--safe-bottom)+4px)]'}`}>
        <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar p-1.5 -m-1">
        {p.players.map((pl, i) => {
          const active = pl.id === p.currentId
          const viewing = pl.id === viewed.id
          return (
            <button
              key={pl.id}
              type="button"
              onClick={() => { if (!pl.hidden) setViewId(pl.id) }}
              className={`shrink-0 flex items-center transition-colors ${compact ? `flex-col gap-0.5 rounded-2xl px-1.5 py-1 ${six ? '' : 'short:py-0.5'}` : 'gap-2 rounded-full pr-3 p-1 min-w-0'} ${viewing ? 'bg-white/12' : ''}`}
              aria-label={`Blatt von ${pl.name}`}
            >
              <span className={`relative ${compact ? `w-9 h-9 text-base ${six ? '' : 'short:w-8 short:h-8'}` : 'w-11 h-11 text-lg'} shrink-0 rounded-full bg-gradient-to-br ${AVATAR_BG[i % 4]} grid place-items-center font-black ${active ? 'ring-[3px] ring-cyan pulse-ring' : 'ring-2 ring-white/20'} ${pl.forfeited ? 'opacity-40 grayscale' : ''}`}>
                {pl.forfeited ? '🏳️' : <Portrait id={pl.id} name={pl.name} />}
                {pl.level !== undefined && (
                  <span className="absolute -bottom-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-gold text-night text-[10px] font-black grid place-items-center">{pl.level}</span>
                )}
                {pl.online !== undefined && (
                  <span className={`absolute -top-0.5 -left-0.5 w-3 h-3 rounded-full border-2 border-night ${pl.online ? 'bg-win' : 'bg-white/30'}`} />
                )}
              </span>
              <span className={`min-w-0 ${compact ? 'text-center' : 'text-left'}`}>
                <span className={`block text-muted font-semibold truncate ${compact ? 'max-w-[60px] text-xs leading-tight' : 'max-w-[90px] text-sm'}`}>{pl.name}</span>
                <span className={`block font-mono font-black leading-none ${compact ? "text-sm" : "text-lg"}`} data-testid={`total-${pl.id}`}>
                  {pl.hidden ? <span className="text-sm">🔒 {Object.keys(pl.scores).length}/{k.cats.length}</span> : secret ? '?' : totals(pl.scores, pl.bonus, p.rules).total}
                </span>
              </span>
            </button>
          )
        })}
        </div>
        <span className="text-sm font-bold text-muted whitespace-nowrap">Runde {Math.min(p.round, k.cats.length)}/{k.cats.length}</span>
        {p.onChat && (
          <button type="button" aria-label="Reaktion senden" onClick={p.onChat} className="w-11 h-11 rounded-full glass grid place-items-center text-xl">💬</button>
        )}
      </div>

      {/* Alle nebeneinander; das eigene Feld lässt sich hier auch auswählen */}
      <Sheet open={table} onClose={() => setTable(false)} title="Tabelle">
        <div className="h-[72dvh] -mx-2 flex flex-col">
          {six && <div className="px-2 pb-2 shrink-0"><GameFilter prefix="gt" /></div>}
          <ZettelTable z={{ rules: p.rules, players: shown }} turn={shown.findIndex((x) => x.id === current.id)} filter={filter} secret={secret} flash={null} pots={{ [current.id]: pots }}
            onPick={(id) => { setViewId(id); setTable(false) }}
            onTap={(c, id) => { if (id !== current.id || !canScore || current.scores[c] !== undefined) return; setViewId(null); setSel(c); fx.hold(); setTable(false) }} />
        </div>
      </Sheet>

      <Sheet open={help} onClose={() => setHelp(false)} title="So geht’s">
        <div className="text-base text-muted mb-3">
          Bis zu 3× würfeln. Würfel antippen = halten. Feld antippen = auswählen, nochmal tippen oder gelben Button = eintragen.
          Oben ab {k.threshold} Punkten gibt’s +{k.bonus} Bonus.{p.rules.extraBonus && ` Jeder weitere ${k.labels.kniffel}: +${extraPts(p.rules)}.`}{p.rules.joker && ' Joker: weiterer Kniffel zählt als Full House/Straße.'}
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {k.cats.map((c) => (
            <div key={c} className="flex items-center gap-3 glass rounded-xl px-3 py-1.5">
              <span className="w-8 grid place-items-center"><CatIcon cat={c} dice={current.dice} icons={icons} /></span>
              <span className="font-bold flex-1">{k.labels[c]}</span>
              <span className="text-sm text-muted text-right">{k.hints[c]}</span>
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
            <div className={`${bigKniffel.length > 8 ? 'text-5xl' : 'text-6xl'} font-black italic text-white text-glow tracking-tight drop-shadow-2xl`}>{bigKniffel}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
