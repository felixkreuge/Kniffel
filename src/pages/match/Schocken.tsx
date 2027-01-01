import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Die } from '../../components/Die'
import { Cup } from '../../components/Cup'
import { Sheet } from '../../components/ui'
import { DECKEL, resolveDice } from '../../lib/cosmetics'
import { useGear } from '../../lib/gear'
import { fx } from '../../lib/fx'
import type { GameProps } from './types'
import { usePaced } from './paced'
import { CALL, fivesKey } from './lucky'

interface Res { score: number; deckel: number; name: string; dice: number[]; rolls: number }

function Deckel({ n, size = 18 }: { n: number; size?: number }) {
  // Stapel aus Bierdeckeln
  const show = Math.min(n, 13)
  const d = DECKEL[useGear('deckel')]
  return (
    <div className="relative" style={{ width: size + 4, height: size + show * 2.2 }}>
      {Array.from({ length: show }, (_, i) => (
        <span key={i} className="absolute left-0 rounded-full border"
          style={{ width: size, height: size * 0.55, bottom: i * 2.2, background: d.bg, borderColor: d.rim }} />
      ))}
    </div>
  )
}

export function Schocken({ m: now, players, me, act, top, local, lucky }: GameProps) {
  const { view: m, lag } = usePaced(now, me, local)
  const st = m.state
  const round = st.round ?? {}
  const myTurn = m.turn === me && m.status === 'playing'
  const cur = players.find((p) => p.user_id === m.turn)
  const curName = cur?.user_id === me ? 'Du' : cur?.profiles?.display_name ?? '…'
  const dice: number[] = round.dice ?? [0, 0, 0]
  const serverHeld: boolean[] | null = round.held === undefined ? [false, false, false] : round.held
  const rollNo: number = round.rollNo ?? 0
  const lim: number = round.maxRolls ?? 3
  const [held, setHeld] = useState<boolean[]>([false, false, false])
  const [acting, setBusy] = useState(false)
  const busy = acting || lag
  const [rollKey, setRollKey] = useState(0)
  const [shaking, setShaking] = useState(false)
  const [rules, setRules] = useState(false)
  const [left, setLeft] = useState(0)
  const lastDice = useRef('')

  // neue Würfel → Animation
  useEffect(() => {
    const k = `${m.turn}-${rollNo}-${dice.join('')}`
    if (rollNo > 0 && k !== lastDice.current && lastDice.current !== '') { setRollKey((x) => x + 1); fx.roll() }
    lastDice.current = k
    if (serverHeld) setHeld(serverHeld) // unbekannt (letzter Wurf): liegen lassen, wie es war
    else if (rollNo <= 1) setHeld([false, false, false])
  }, [m.turn, rollNo, dice.join('')]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!m.deadline) return
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((new Date(m.deadline!).getTime() - Date.now()) / 1000))), 500)
    return () => clearInterval(t)
  }, [m.deadline])
  // Rundenergebnis ansagen
  const lastKey = useRef('')
  useEffect(() => {
    const k = JSON.stringify(st.last ?? '')
    if (st.last && lastKey.current && k !== lastKey.current) {
      if (st.last.loser === me) fx.zero(); else fx.score()
      if (st.last.hand === 'Schock aus') fx.kniffel()
    }
    lastKey.current = k
  }, [st.last, me])

  const doRoll = async () => {
    setBusy(true); setShaking(true); fx.shake()
    await new Promise((r) => setTimeout(r, 600))
    await act('schocken_roll', { p_id: m.id, p_held: rollNo === 0 ? null : held })
    setShaking(false); setBusy(false)
  }
  const stand = async () => { setBusy(true); await act('schocken_stand', { p_id: m.id }); setBusy(false) }
  const flip = async () => { setBusy(true); await act('schocken_flip', { p_id: m.id }); fx.hold(); setBusy(false) }
  const sixes = dice.filter((d) => d === 6).length
  const canFlip = myTurn && !!m.settings.flip6 && rollNo > 0 && rollNo < lim && sixes >= 2 && !round.mustRoll

  // Pass & Play: das Handy ist nach dem letzten Wurf schon beim Nächsten, also zählen alle am Tisch
  const fives = m.status !== 'playing' || shaking ? null : (local ? [me, ...players.map((p) => p.user_id).reverse()] : [me]).map((u) => fivesKey(m, u)).find((k) => k && !lucky?.sent.includes(k))

  const botShakes = rollNo === 0 && !!cur?.is_bot && m.status === 'playing'
  const results: Record<string, Res> = round.results ?? {}
  const active: string[] = st.active ?? []
  const halfName = st.half === 3 ? 'Finale' : `${st.half}. Halbzeit`
  const curStyle = resolveDice(cur?.profiles?.dice)
  const last = st.last as { winner: string; loser: string; amount: number; hand: string } | undefined
  const nameOf = (id: string) => (id === me ? 'Du' : players.find((p) => p.user_id === id)?.profiles?.display_name ?? '?')

  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      {top}
      <div className="px-3 flex flex-col gap-3 pb-safe" data-testid="table" data-turn={myTurn ? '1' : '0'} data-rollno={rollNo}>
        {/* Halbzeit & Mitte */}
        <div className="glass rounded-2xl p-3 flex items-center gap-3">
          <Deckel n={st.pot ?? 0} size={26} />
          <div className="flex-1">
            <div className="font-black">{halfName}{m.settings.halves === 1 ? ' (Kurz)' : ''}</div>
            <div className="text-xs text-muted">{st.pot > 0 ? `${st.pot} Deckel in der Mitte` : 'Mitte leer – jetzt wird ausgespielt'}</div>
          </div>
          <button onClick={() => setRules(true)} className="w-8 h-8 rounded-full bg-white/10 font-black">?</button>
        </div>

        {/* Letzte Runde */}
        <AnimatePresence mode="wait">
          {last && (
            <motion.div key={JSON.stringify(last)} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className="rounded-xl bg-gold/15 border border-gold/40 px-3 py-2 text-sm text-center" data-testid="schocken-last">
              <b>{nameOf(last.loser)}</b> {last.loser === me ? 'kassierst' : 'kassiert'} <b>{last.amount} Deckel</b> · {nameOf(last.winner)} mit <b>{last.hand}</b>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Spieler */}
        <div className="flex flex-col gap-1.5" data-testid="schocken-players">
          {players.map((p) => {
            const r = results[p.user_id]
            const isCur = p.user_id === m.turn
            const out = !active.includes(p.user_id)
            return (
              <div key={p.user_id} className={`rounded-2xl px-3 ${players.length > 3 ? 'py-1' : 'py-2'} flex items-center gap-2 ${isCur ? 'bg-cyan/15 ring-1 ring-cyan' : 'bg-white/5'} ${out ? 'opacity-40' : ''}`}>
                <span className="w-8 h-8 rounded-full bg-hertha grid place-items-center font-black text-sm">{p.profiles?.display_name?.[0]?.toUpperCase()}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm truncate">{p.user_id === me ? 'Du' : p.profiles?.display_name}{p.forfeited ? ' 🏳️' : ''}{(st.halfLosers ?? []).includes(p.user_id) ? ' · 🍺'.repeat((st.halfLosers as string[]).filter((x) => x === p.user_id).length) : ''}</div>
                  <div className="text-[11px] text-muted">
                    {out ? 'raus – keine Deckel' : isCur ? (myTurn ? 'Du bist dran' : 'würfelt …') : r ? `${r.name} · ${r.rolls}× gewürfelt` : 'wartet'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5"><Deckel n={st.deckel?.[p.user_id] ?? 0} /><span className="font-mono font-black w-5 text-right">{st.deckel?.[p.user_id] ?? 0}</span></div>
              </div>
            )
          })}
        </div>

        {/* Würfel */}
        <div className="glass rounded-[24px] p-3 flex flex-col items-center gap-2">
          <div className="text-xs font-bold text-muted">
            {curName} · {st.done ? '✋ fertig nach ' : ''}Wurf {rollNo}/{lim}{round.maxRolls ? ` (Vorgabe ${round.maxRolls})` : ''}{left > 0 && m.mode === 'live' ? ` · ${left}s` : ''}
          </div>
          {/* Wie beim Kniffel: oben rausgelegt, unten im Becher */}
          <div className="relative w-full max-w-[280px] h-[132px]" data-testid="schocken-tray">
            <div className={`absolute inset-x-0 top-0 h-16 rounded-2xl border-2 border-dashed grid place-items-center ${held.some(Boolean) ? 'border-gold bg-gold/15' : 'border-gold/40 bg-gold/5'}`}>
              {!(rollNo > 0 && held.some(Boolean)) && <span className="text-sm font-black text-gold/80">Rausgelegt</span>}
            </div>
            <div className="absolute inset-x-0 bottom-0 h-16 rounded-2xl bg-navy/60" />
            {rollNo > 0 && dice.map((d, i) => {
              const inCup = shaking && !held[i]
              return (
                <motion.div key={i} className="absolute bottom-1 w-14 h-14" style={{ left: `calc(${(i * 2 + 1) * (100 / 6)}% - 28px)` }} initial={false}
                  animate={{ y: held[i] ? -68 : 0, opacity: inCup ? 0 : 1, scale: inCup ? 0.3 : 1 }} transition={{ type: 'spring', stiffness: 420, damping: 24 }}>
                  <Die value={d} style={curStyle} size={56} rollKey={rollKey} held={held[i]} label={`Würfel ${d}${held[i] ? ', rausgelegt' : ''}`}
                    onClick={() => { if (myTurn && rollNo < lim && !busy && !round.mustRoll) { setHeld(held.map((h, j) => (j === i ? !h : h))); fx.hold() } }} />
                </motion.div>
              )
            })}
            {(rollNo === 0 || shaking) && <div className="absolute inset-x-0 bottom-0 grid place-items-center pointer-events-none"><Cup id={cur?.profiles?.cup ?? 'hertha'} size={60} shaking={shaking || botShakes} /></div>}
          </div>
          {/* Immer gleich hoch, damit nichts springt */}
          <div className="w-full h-12 flex items-center justify-center gap-2">
            {rollNo > 0 && <div className="font-black text-gold whitespace-nowrap" data-testid="schocken-hand">{handName(dice)}</div>}
            {fives && lucky && (
              <motion.button key={fives} type="button" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }} whileTap={{ scale: 0.95 }} onClick={() => lucky.call(fives)} data-testid="lucky-call"
                className="h-12 min-w-0 px-3 rounded-2xl border-2 border-gold/60 text-gold text-[13px] leading-tight font-black">🍀 {CALL}</motion.button>
            )}
          </div>
        </div>

        {myTurn ? (
          <div className="sticky bottom-0 -mx-3 px-3 py-2 bg-night/90 grid grid-cols-2 gap-2">
            <motion.button whileTap={{ scale: 0.95 }} disabled={busy || rollNo >= lim || (rollNo > 0 && held.every(Boolean))} onClick={doRoll} data-testid="schocken-roll"
              className="h-16 rounded-2xl btn-primary font-black text-lg disabled:opacity-40">🎲 Würfeln ({lim - rollNo})</motion.button>
            <motion.button whileTap={{ scale: 0.95 }} disabled={busy || rollNo === 0 || !!round.mustRoll} onClick={stand} data-testid="schocken-stand"
              className="h-16 rounded-2xl btn-gold font-black text-lg disabled:opacity-40">✋ Stehen</motion.button>
            {canFlip && <motion.button whileTap={{ scale: 0.95 }} disabled={busy} onClick={flip} data-testid="schocken-flip"
              className="col-span-2 h-12 rounded-2xl bg-white/10 font-black">🔄 Zwei Sechsen → Eins drehen</motion.button>}
            {round.mustRoll && <div className="col-span-2 text-center text-xs text-gold font-bold">Gedreht! Jetzt die andere Sechs nochmal würfeln.</div>}
          </div>
        ) : (
          <div className="h-16 grid place-items-center text-muted font-bold">{m.status === 'playing' ? `${curName} ist dran …` : ''}</div>
        )}
      </div>

      <Sheet open={rules} onClose={() => setRules(false)} title="Schocken – Wertung">
        <div className="flex flex-col gap-1.5 text-sm mb-3">
          {[['Schock aus', '1-1-1', 'alle 13'], ['Jule', '4-2-1', '7'], ['Schock 6 … 3', '1-1-6 … 1-1-3', '6 … 3'], ['Schock doof', '1-1-2', '2'], ['General', 'drei gleiche', '3'], ['Straße', 'z. B. 3-4-5', '2'], ['Zahl', 'höchste Zahl', '1']].map(([n, d, k]) => (
            <div key={n} className="glass rounded-xl px-3 py-2 flex"><b className="w-28">{n}</b><span className="flex-1 text-muted">{d}</span><span className="font-black text-gold">{k}</span></div>
          ))}
        </div>
        <p className="text-xs text-muted mb-3">Der Erste legt fest, wie oft gewürfelt werden darf. Wer die Runde verliert, kassiert so viele Deckel, wie der beste Wurf wert ist – erst aus der Mitte, dann vom Sieger. Wer alle 13 hat, verliert die Halbzeit. Gleicher Wurf: weniger Würfe gewinnt, bei gleich vielen ist nachgelegt besser.</p>
      </Sheet>
    </div>
  )
}

function handName(d: number[]) {
  const s = [...d].sort((a, b) => b - a)
  const [a, b, c] = s
  if (a === 1 && b === 1 && c === 1) return 'SCHOCK AUS!'
  if (a === 4 && b === 2 && c === 1) return 'Jule!'
  if (b === 1 && c === 1) return a === 2 ? 'Schock doof' : `Schock ${a}`
  if (a === b && b === c) return 'General'
  if (a === b + 1 && b === c + 1) return 'Straße'
  return `${a}-${b}-${c}`
}
