import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { useAuth } from '../lib/auth'
import { GameMenu } from '../components/GameMenu'
import { SecretToggle } from '../components/ZettelSettings'
import { GameView, PlayerView } from '../components/GameView'
import { TopBar } from '../components/ui'
import { DICE_PRESETS, resolveDice } from '../lib/cosmetics'
import { loadRules, loadSixExtra } from './match/rulesStore'
import { Category, Rules, Scores, extraBonusFor, isComplete, jokerActive, newRules, noDice, noHold, pointsFor, totals } from '../lib/scoring'
import { fx } from '../lib/fx'
import { botHold, botPick, botShouldStop } from '../lib/bot'

interface LP { id: string; name: string; scores: Scores; bonus: number; bot?: boolean; preset: string; cup: string }
const rnd = () => 1 + Math.floor(Math.random() * 6)
const ROLL_MS = 900
const LOCAL_PRESETS = ['hertha', 'ruby', 'gold', 'toxic']
const LOCAL_CUPS = ['hertha', 'leder', 'gold', 'neon']

export function LocalGame() {
  const { mode } = useParams<{ mode: 'bot' | 'pass' }>()
  const [params] = useSearchParams()
  const [rules] = useState<Rules>(() => (params.get('v') === 'six' ? newRules(true, loadSixExtra()) : loadRules()))
  const six = rules.variant === 'six'
  const { profile } = useAuth()
  const nav = useNavigate()
  const [setup, setSetup] = useState(mode === 'pass')
  const [names, setNames] = useState<string[]>([profile!.display_name, 'Kumpel'])
  const [players, setPlayers] = useState<LP[]>(() =>
    mode === 'bot'
      ? [
          { id: 'me', name: 'Du', scores: {}, bonus: 0, preset: 'mine', cup: profile!.cup },
          { id: 'bot', name: 'Kalle (Bot)', scores: {}, bonus: 0, bot: true, preset: 'carbon', cup: 'carbon' },
        ]
      : [],
  )
  const [cur, setCur] = useState(0)
  const [dice, setDice] = useState(() => noDice(rules))
  const [held, setHeld] = useState(() => noHold(rules))
  const [rollNo, setRollNo] = useState(0)
  const [rollKey, setRollKey] = useState(0)
  const [rolling, setRolling] = useState(false)
  const [handover, setHandover] = useState<string | null>(null)
  // Testspiel aus „Kniffel-Song“ (?test=3): die ersten eigenen Würfe sind ein Kniffel. Läuft nur hier auf dem Handy, zählt nirgends
  const gift = useRef(mode === 'bot' ? Math.min(3, Number(params.get('test')) || 0) : 0)
  const [gifts, setGifts] = useState(gift.current)
  const state = useRef({ dice, held, rollNo, players, cur })
  state.current = { dice, held, rollNo, players, cur }

  const done = players.length > 0 && players.every((p) => isComplete(p.scores, rules))
  const current = players[cur]

  const doRoll = (h: boolean[]) => {
    const s = state.current
    if (s.rollNo >= 3) return
    const hh = s.rollNo === 0 ? noHold(rules) : h
    setRolling(true)
    fx.shake()
    setTimeout(() => {
      if (gift.current > 0 && !s.players[s.cur].bot) {
        setGifts(--gift.current)
        const kept = hh.indexOf(true) // gehaltene Würfel bleiben, wie sie sind
        let n = kept >= 0 ? s.dice[kept] : rnd()
        while (kept < 0 && n === s.dice[0]) n = rnd()
        setDice(s.dice.map((v, i) => (hh[i] ? v : n)))
      } else setDice(s.dice.map((v, i) => (hh[i] ? v : rnd())))
      setHeld(hh)
      setRollNo(s.rollNo + 1)
      setRollKey((k) => k + 1)
      fx.roll()
      setTimeout(() => setRolling(false), ROLL_MS)
    }, 750)
  }

  const doScore = (c: Category) => {
    const s = state.current
    const p = s.players[s.cur]
    if (p.scores[c] !== undefined || s.rollNo === 0) return
    const pts = pointsFor(s.dice, c, rules, jokerActive(s.dice, p.scores, rules))
    const bon = extraBonusFor(s.dice, p.scores, rules)
    if (pts > 0) fx.score(); else fx.zero()
    const np = s.players.map((x, i) => (i === s.cur ? { ...x, scores: { ...x.scores, [c]: pts }, bonus: x.bonus + bon } : x))
    setPlayers(np)
    setRollNo(0)
    setHeld(noHold(rules))
    const next = (s.cur + 1) % np.length
    setCur(next)
    if (mode === 'pass' && !np.every((x) => isComplete(x.scores, rules))) setHandover(np[next].name)
    if (np.every((x) => isComplete(x.scores, rules))) {
      const best = Math.max(...np.map((x) => totals(x.scores, x.bonus, rules).total))
      if (totals(np[0].scores, np[0].bonus, rules).total === best) fx.win()
    }
  }

  // Bot spielt
  useEffect(() => {
    if (!current?.bot || done || rolling) return
    const t = setTimeout(() => {
      const s = state.current
      if (s.rollNo === 0) return doRoll(s.held)
      if (s.rollNo >= 3 || botShouldStop(s.dice, current.scores, rules)) return doScore(botPick(s.dice, current.scores, rules))
      const h = botHold(s.dice, current.scores, rules)
      setHeld(h)
      setTimeout(() => doRoll(h), 500)
    }, 700)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, rollNo, rolling, done, current?.bot])

  if (setup) {
    return (
      <div className="min-h-dvh max-w-md mx-auto flex flex-col">
        <TopBar back="/" title={six ? '6er-Kniffel · Pass & Play' : 'Pass & Play'} />
        <div className="px-4 flex flex-col gap-3">
          <p className="text-sm text-muted">Ein Handy, mehrere Spieler. Nach jedem Zug wird weitergegeben. (Zählt nicht in die Statistik.)</p>
          {names.map((n, i) => (
            <div key={i} className="flex gap-2">
              <input
                value={n}
                onChange={(e) => setNames(names.map((x, j) => (j === i ? e.target.value.slice(0, 14) : x)))}
                className="flex-1 h-12 rounded-2xl glass px-4 font-semibold outline-none focus:ring-2 ring-cyan"
                aria-label={`Spieler ${i + 1}`}
              />
              {names.length > 2 && <button onClick={() => setNames(names.filter((_, j) => j !== i))} className="w-12 h-12 rounded-2xl glass text-loss">✕</button>}
            </div>
          ))}
          {names.length < 4 && <button onClick={() => setNames([...names, `Spieler ${names.length + 1}`])} className="h-12 rounded-2xl border border-dashed border-white/30 text-muted font-semibold">+ Spieler</button>}
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={() => {
              setPlayers(names.map((n, i) => ({ id: `p${i}`, name: n.trim() || `Spieler ${i + 1}`, scores: {}, bonus: 0, preset: i === 0 ? 'mine' : LOCAL_PRESETS[i], cup: i === 0 ? profile!.cup : LOCAL_CUPS[i] })))
              setSetup(false)
              setHandover(names[0].trim() || 'Spieler 1')
            }}
            className="h-14 mt-2 rounded-2xl btn-primary font-black text-lg"
          >
            Anpfiff
          </motion.button>
        </div>
      </div>
    )
  }

  const views: PlayerView[] = players.map((p) => ({
    id: p.id, name: p.name, scores: p.scores, bonus: p.bonus, cup: p.cup,
    dice: p.preset === 'mine' ? resolveDice(profile!.dice) : { preset: p.preset, ...DICE_PRESETS[p.preset].style },
  }))
  const sorted = [...players].sort((a, b) => totals(b.scores, b.bonus, rules).total - totals(a.scores, a.bonus, rules).total)

  return (
    <>
      <GameView
        players={views}
        currentId={current?.id ?? null}
        canAct={!current?.bot && !done && !handover}
        dice={dice}
        held={held}
        rollNo={rollNo}
        rollKey={rollKey}
        rolling={rolling}
        busy={rolling}
        rules={rules}
        over={done}
        round={Math.min(...players.map((p) => Object.keys(p.scores).length)) + 1}
        onToggleHold={(i) => { fx.hold(); setHeld(held.map((x, j) => (j === i ? !x : x))) }}
        onRoll={() => doRoll(held)}
        onScore={doScore}
        top={<TopBar back="/" title={<span className="text-base">{params.get('test') ? `Testspiel${gifts ? ` · noch ${gifts}× Kniffel` : ''}` : mode === 'bot' ? 'Gegen Kalle (Bot)' : 'Pass & Play'}{six && !params.get('test') ? ' · 6er' : ''}</span>}
          right={<GameMenu six={six}>{() => <div className="glass rounded-2xl px-4"><SecretToggle /></div>}</GameMenu>} />}
        waitingText={current?.bot ? 'Kalle überlegt…' : '…'}
      />
      <AnimatePresence>
        {handover && !done && (
          <motion.button
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setHandover(null)}
            className="fixed inset-0 z-50 bg-night/90 grid place-items-center text-center px-8"
          >
            <div>
              <div className="text-6xl mb-4">📱➡️</div>
              <div className="text-muted font-semibold">Handy geben an</div>
              <div className="text-4xl font-black mt-1">{handover}</div>
              <div className="mt-8 text-sm text-cyan font-bold">Tippen, wenn bereit</div>
            </div>
          </motion.button>
        )}
        {done && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 bg-night/92 grid place-items-center px-6">
            <div className="w-full max-w-sm glass rounded-[28px] p-6 text-center">
              <div className="text-4xl font-black italic text-gold">{sorted[0].name === 'Du' ? 'SIEG! 🏆' : `${sorted[0].name} gewinnt`}</div>
              <div className="flex flex-col gap-2 mt-5">
                {sorted.map((p, i) => (
                  <div key={p.id} className={`rounded-2xl p-3 flex items-center gap-3 ${i === 0 ? 'bg-gold/15 border border-gold/40' : 'bg-white/5'}`}>
                    <span>{i === 0 ? '👑' : '🎲'}</span>
                    <span className="flex-1 text-left font-bold">{p.name}</span>
                    <span className="font-mono text-2xl font-black">{totals(p.scores, p.bonus, rules).total}</span>
                  </div>
                ))}
              </div>
              <div className="text-sm text-muted mt-4 leading-snug" data-testid="local-no-coins">{mode === 'bot' ? 'Gegen den Bot' : 'Pass & Play'} ist zum Üben: keine Coins, keine Statistik. Coins gibt’s online gegen Kumpels und im Solo.</div>
              <button onClick={() => window.location.reload()} className="w-full h-14 mt-4 rounded-2xl btn-primary font-black text-lg">Nochmal</button>
              <button onClick={() => nav('/')} className="w-full h-12 mt-2 rounded-2xl bg-white/10 font-bold">Startseite</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
