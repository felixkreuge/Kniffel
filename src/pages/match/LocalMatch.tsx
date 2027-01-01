// Pass & Play für Saal-Spiele: ein Handy, alle Regeln lokal (src/games/<id>/rules.ts), keine Coins, keine Statistik
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Sheet, TopBar, useToast } from '../../components/ui'
import { fx } from '../../lib/fx'
import { Ctx, GameError, clone, newCtx } from '../../games/engine'
import { LOCAL_RULES } from '../../games'
import { GAMES, SaalGame, GameProps } from './types'
import { RulesSheet } from './MatchPage'
import { Ships } from './Ships'
import { Schocken } from './Schocken'
import { useLucky } from './lucky'
import { DONE_MS, LAST_MS } from './paced'
import { MauMau } from './MauMau'
import { Slf } from './Slf'
import { SlfRounds } from './SlfPoints'

const COMPONENTS: Record<SaalGame, (p: GameProps) => JSX.Element> = { ships: Ships, schocken: Schocken, maumau: MauMau, slf: Slf }

interface Setup { game: SaalGame; names: string[]; settings: Record<string, unknown> }

function start(s: Setup): Ctx {
  const c = newCtx(s.game, s.names, s.settings)
  LOCAL_RULES[s.game].init(c)
  return c
}

export function LocalMatch() {
  const { game } = useParams<{ game: SaalGame }>()
  const nav = useNavigate()
  const toast = useToast()
  const setup = useMemo<Setup | null>(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem('saal-local') ?? 'null') as Setup | null
      if (s && s.game === game && GAMES[s.game]) return s
    } catch { /* egal */ }
    return game && GAMES[game] ? { game, names: ['Spieler 1', 'Spieler 2'], settings: {} } : null
  }, [game])
  const [ctx, setCtx] = useState<Ctx | null>(() => (setup ? start(setup) : null))
  const [shown, setShown] = useState<string | null>(null) // wer das Handy gerade bestätigt hat
  const [hold, setHold] = useState<string | null>(null) // Schiffe: Einschlag noch ansehen, bevor weitergegeben wird
  const [rounds, setRounds] = useState(false)
  const [seen, setSeen] = useState(false) // Schiffe: Schlachtfeld am Ende angesehen
  const [menu, setMenu] = useState(false)
  const [rules, setRules] = useState(false)

  const lucky = useLucky(null, '', ctx?.players ?? [], true)

  const r = setup ? LOCAL_RULES[setup.game] : null
  const next = ctx && r ? r.actor(ctx) : null
  const actor = hold ?? next
  const secret = !!(ctx && r?.secret(ctx))
  const nameOf = (u: string | null) => ctx?.players.find((p) => p.user_id === u)?.profiles?.display_name ?? '?'

  // ohne Geheimes: Spielerwechsel nur ansagen
  useEffect(() => { if (actor && !secret) setShown(actor) }, [actor, secret])

  const run = useCallback(async <T,>(fn: string, args: Record<string, unknown>, loud: boolean): Promise<T | null> => {
    if (!ctx || !r || !actor || hold) return null
    const h = r.rpc[fn]
    if (!h) return null
    const next = clone(ctx)
    try {
      const res = h(next, actor, args)
      next.m.updated_at = new Date().toISOString()
      setCtx(next)
      if (setup?.game === 'ships' && ['ships_shoot', 'ships_special'].includes(fn) && r.actor(next) !== actor) {
        setHold(actor); setTimeout(() => setHold(null), next.m.status === 'finished' ? 2800 : 2100)
      }
      // Schocken: der letzte erlaubte Wurf gibt sofort weiter, erst noch ansehen
      if (setup?.game === 'schocken' && r.actor(next) !== actor) { setHold(actor); setTimeout(() => setHold(null), fn === 'schocken_stand' ? DONE_MS : LAST_MS) }
      if (next.m.status === 'finished' && ctx.m.status !== 'finished') fx.win()
      return (res ?? null) as T
    } catch (e) {
      if (loud) toast(e instanceof GameError ? e.message : 'Ups, das ging schief', 'error')
      return null
    }
  }, [ctx, r, actor, hold, setup, toast])
  const act = useCallback(<T,>(fn: string, args: Record<string, unknown>) => run<T>(fn, args, true), [run])
  const rpc = useCallback(<T,>(fn: string, args: Record<string, unknown>) => run<T>(fn, args, false), [run])

  if (!setup || !ctx || !r) return <div className="h-dvh grid place-items-center text-center px-8"><div>Kein Spiel eingerichtet.<button onClick={() => nav('/')} className="block mx-auto mt-4 underline">Zur Startseite</button></div></div>

  const info = GAMES[setup.game]
  const Game = COMPONENTS[setup.game]
  const finished = ctx.m.status !== 'playing' && !hold
  const handover = !finished && actor && secret && shown !== actor
  const top = (
    <TopBar back="/" title={<span className="text-base">{info.icon} {info.name} <span className="text-xs text-muted">· Pass & Play</span></span>}
      right={<div className="flex gap-1.5">
        <button type="button" aria-label="Regeln" data-testid="rules" onClick={() => setRules(true)} className="w-10 h-10 rounded-full glass font-black">?</button>
        <button type="button" aria-label="Menü" onClick={() => setMenu(true)} className="w-10 h-10 rounded-full glass font-black">⋯</button>
      </div>} />
  )
  const winners = ctx.m.winners ?? []
  const sorted = [...ctx.players].sort((a, b) => Number(winners.includes(b.user_id)) - Number(winners.includes(a.user_id)) || b.score - a.score)

  return (
    <div data-testid="local-match" data-actor={actor ?? ''}>
      {handover ? (
        <div className="min-h-dvh max-w-md mx-auto flex flex-col">
          {top}
          <div className="flex-1 grid place-items-center px-6 text-center">
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} key={actor}>
              <div className="text-6xl mb-4">📱</div>
              <div className="text-sm text-muted font-bold">Handy weitergeben an</div>
              <div className="text-4xl font-black italic text-glow mt-1 mb-2" data-testid="handover-name">{nameOf(actor)}</div>
              <div className="text-sm text-muted mb-8">Die anderen schauen kurz weg 🙈</div>
              <motion.button whileTap={{ scale: 0.97 }} onClick={() => { setShown(actor); fx.turn() }} data-testid="handover-go" className="h-14 px-10 rounded-2xl btn-gold font-black text-lg">Ich bin {nameOf(actor)} – zeigen</motion.button>
            </motion.div>
          </div>
        </div>
      ) : (
        <>
          {!finished && actor && !secret && (
            <div className="fixed top-[68px] inset-x-0 z-30 flex justify-center pointer-events-none">
              <span className="text-xs font-black rounded-full bg-cyan text-night px-3 py-1 shadow-lg" data-testid="local-turn">{nameOf(actor)} ist dran</span>
            </div>
          )}
          <Game key={setup.game === 'schocken' ? 'schocken' : `${actor ?? 'x'}-${secret}`} m={setup.game === 'maumau' ? { ...ctx.m, state: { ...ctx.m.state, pile: ctx.hidden.discard?.length ?? 0, stock: ctx.hidden.deck?.length ?? 0 } } : ctx.m} players={ctx.players} me={actor ?? ctx.players[0].user_id} priv={ctx.priv[actor ?? 'p0'] ?? {}} act={act} rpc={rpc} top={top} done={() => setSeen(true)} local lucky={lucky} />
        </>
      )}
      {lucky.layer}
      <RulesSheet open={rules} onClose={() => setRules(false)} m={ctx.m} />
      <Sheet open={menu} onClose={() => setMenu(false)} title="Pass & Play">
        <div className="flex flex-col gap-2 pb-2">
          <button onClick={() => { setCtx(start(setup)); setShown(null); setSeen(false); setMenu(false) }} className="h-12 rounded-2xl bg-white/10 font-bold">Neu starten 🔁</button>
          <button onClick={() => nav('/')} className="h-12 rounded-2xl border border-loss/50 text-loss font-bold">Beenden</button>
        </div>
      </Sheet>
      {setup.game === 'slf' && <SlfRounds open={rounds} onClose={() => setRounds(false)} m={ctx.m} players={ctx.players} me="" />}
      <AnimatePresence>
        {finished && (setup.game !== 'ships' || seen) && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 bg-night/92 grid place-items-center px-6">
            <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', damping: 15 }} className="w-full max-w-sm glass rounded-[28px] p-6 text-center">
              <div className="text-3xl font-black italic text-gold" data-testid="result-title">{winners.length === 1 ? `${nameOf(winners[0])} gewinnt! 🏆` : winners.length ? 'Sieger:innen 🏆' : 'Unentschieden'}</div>
              <div className="flex flex-col gap-2 mt-5">
                {sorted.map((p) => (
                  <div key={p.user_id} className={`rounded-2xl p-3 flex items-center gap-3 ${winners.includes(p.user_id) ? 'bg-gold/15 border border-gold/40' : 'bg-white/5'}`}>
                    <span className="text-xl">{winners.includes(p.user_id) ? '👑' : '🎲'}</span>
                    <span className="flex-1 text-left font-bold">{p.profiles?.display_name}</span>
                    {setup.game !== 'ships' && setup.game !== 'schocken' && <span className="font-mono text-xl font-black">{p.score}</span>}
                    {setup.game === 'schocken' && ctx.m.state.loser === p.user_id && <span className="text-xs font-black text-loss">zahlt die Runde 🍺</span>}
                  </div>
                ))}
              </div>
              <div className="text-xs text-muted mt-3">Pass & Play zählt nicht für Coins und Statistik.</div>
              <div className="flex flex-col gap-2 mt-5">
                <motion.button whileTap={{ scale: 0.97 }} onClick={() => { setCtx(start(setup)); setShown(null); setSeen(false) }} data-testid="rematch" className="h-14 rounded-2xl btn-primary font-black text-lg">Nochmal 🔁</motion.button>
                {setup.game === 'slf' && <button onClick={() => setRounds(true)} data-testid="slf-rounds-open" className="h-12 rounded-2xl bg-white/10 font-bold">Alle Runden ansehen 📊</button>}
                {setup.game === 'ships' && <button onClick={() => setSeen(false)} data-testid="ships-board" className="h-12 rounded-2xl bg-white/10 font-bold">Flotten nochmal ansehen 👀</button>}
                <button onClick={() => nav('/')} className="h-12 rounded-2xl bg-white/10 font-bold">Startseite</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
