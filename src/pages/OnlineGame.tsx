import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useAuth } from '../lib/auth'
import { errText, supabase } from '../lib/supabase'
import type { Game, GamePlayer, Profile } from '../lib/types'
import { GameView, PlayerView } from '../components/GameView'
import { Sheet, Spinner, TopBar, useToast } from '../components/ui'
import { resolveDice } from '../lib/cosmetics'
import { Category, DEFAULT_RULES, LABELS, totals } from '../lib/scoring'
import { fx } from '../lib/fx'
import { fmt, levelFor } from '../lib/levels'
import { Cup } from '../components/Cup'

const EMOJIS = ['🔥', '😂', '😤', '🍀', '👏', '💀', '🥶', '🐻']
const ROLL_MS = 900

export function OnlineGame() {
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const me = profile!.id
  const nav = useNavigate()
  const toast = useToast()

  const [game, setGame] = useState<Game | null>(null)
  const [players, setPlayers] = useState<GamePlayer[]>([])
  const [err, setErr] = useState('')
  const [rolling, setRolling] = useState(false)
  const [pending, setPending] = useState(false)
  const [rollKey, setRollKey] = useState(0)
  const [held, setHeld] = useState<boolean[]>([false, false, false, false, false])
  const [banner, setBanner] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const [online, setOnline] = useState<Set<string>>(new Set())
  const [flying, setFlying] = useState<{ id: number; e: string; mine: boolean }[]>([])
  const gameRef = useRef<Game | null>(null)
  const chRef = useRef<RealtimeChannel | null>(null)
  const busy = useRef(false)
  const heldTimer = useRef<ReturnType<typeof setTimeout>>()

  const loadPlayers = useCallback(async () => {
    const { data } = await supabase.from('game_players').select('*, profiles(*)').eq('game_id', id!).order('seat')
    if (data) setPlayers(data as GamePlayer[])
  }, [id])

  const showBanner = (t: string) => {
    setBanner(t)
    setTimeout(() => setBanner((b) => (b === t ? null : b)), 2800)
  }

  /** Neuer Spielstand vom Server (eigener Zug oder Realtime). */
  const apply = useCallback((g: Game, fromRealtime = false) => {
    // Eigener Wurf kommt auch per Realtime – die RPC-Antwort ist dann maßgeblich
    if (fromRealtime && busy.current && g.last_move?.by === me) return
    const prev = gameRef.current
    if (prev && fromRealtime && new Date(g.updated_at) < new Date(prev.updated_at)) return
    gameRef.current = g
    const isNewRoll = prev && g.roll_no > 0 && (g.roll_no !== prev.roll_no || g.current_player !== prev.current_player) && g.last_move?.type === 'roll'
    if (fromRealtime && isNewRoll && g.last_move?.by !== me) {
      // Gegner hat gewürfelt → erst einsammeln + schütteln, dann auskippen
      setRolling(true)
      fx.shake()
      setTimeout(() => {
        fx.roll()
        setRollKey((k) => k + 1)
        setHeld(g.held)
        setGame(gameRef.current ?? g)
        setTimeout(() => setRolling(false), ROLL_MS)
      }, 800)
      return
    }
    if (prev && prev.current_player !== g.current_player) {
      if (g.current_player === me && g.status === 'playing' && g.mode === 'duel') fx.turn()
      if (g.last_move?.type === 'score' && g.last_move.by !== me) {
        const pl = playersRef.current.find((p) => p.user_id === g.last_move!.by)
        showBanner(`${pl?.profiles?.display_name ?? 'Gegner'}: ${LABELS[g.last_move.cat as Category]} → ${g.last_move.points}${g.last_move.bonus ? ` +${g.last_move.bonus}` : ''}`)
      }
    }
    if (prev && prev.status !== 'finished' && g.status === 'finished') {
      if (g.winner === me) fx.win()
      if (g.last_move?.type === 'forfeit' && g.last_move.by !== me) toast('Dein Gegner hat aufgegeben 🏳️', 'good')
    }
    if (prev && !prev.rematch_id && g.rematch_id && fromRealtime) toast('Revanche wartet! 🔁', 'good')
    // Gehaltene Würfel: im eigenen Zug lokal führend
    if (!(g.current_player === me && g.roll_no > 0 && fromRealtime)) setHeld(g.held)
    setGame(g)
  }, [me, toast])

  const playersRef = useRef<GamePlayer[]>([])
  playersRef.current = players

  useEffect(() => {
    let alive = true
    gameRef.current = null
    ;(async () => {
      const { data, error } = await supabase.from('games').select('*').eq('id', id!).maybeSingle()
      if (!alive) return
      if (error || !data) { setErr('Spiel nicht gefunden'); return }
      apply(data as Game)
      loadPlayers()
    })()

    const ch = supabase.channel(`game-${id}`, { config: { presence: { key: me }, broadcast: { self: false } } })
    ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${id}` }, (p) => {
      apply(p.new as Game, true)
    })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_players', filter: `game_id=eq.${id}` }, () => loadPlayers())
      .on('broadcast', { event: 'held' }, ({ payload }) => {
        if (gameRef.current?.current_player !== me) setHeld(payload.held)
      })
      .on('broadcast', { event: 'emoji' }, ({ payload }) => flyEmoji(payload.e, false))
      .on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(ch.presenceState()))))
      .subscribe(async (s) => {
        if (s === 'SUBSCRIBED') {
          await ch.track({ at: Date.now() })
          // Nach (Re-)Connect frisch laden, falls etwas verpasst wurde
          const { data } = await supabase.from('games').select('*').eq('id', id!).maybeSingle()
          if (data && alive) apply(data as Game)
          loadPlayers()
        }
      })
    chRef.current = ch
    const onVis = () => { if (document.visibilityState === 'visible') { supabase.from('games').select('*').eq('id', id!).maybeSingle().then(({ data }) => data && apply(data as Game)); loadPlayers() } }
    document.addEventListener('visibilitychange', onVis)
    return () => { alive = false; supabase.removeChannel(ch); document.removeEventListener('visibilitychange', onVis) }
  }, [id, me, apply, loadPlayers])

  const flyEmoji = (e: string, mine: boolean) => {
    const fid = Date.now() + Math.random()
    setFlying((f) => [...f, { id: fid, e, mine }])
    setTimeout(() => setFlying((f) => f.filter((x) => x.id !== fid)), 2200)
  }

  const myTurn = game?.status === 'playing' && game.current_player === me

  const roll = async () => {
    if (!game || busy.current || !myTurn) return
    busy.current = true
    setRolling(true)
    fx.shake()
    const t0 = Date.now()
    const { data, error } = await supabase.rpc('roll_dice', { p_game: game.id, p_held: game.roll_no === 0 ? null : held })
    const wait = Math.max(0, 800 - (Date.now() - t0)) // Becher darf schütteln
    await new Promise((r) => setTimeout(r, wait))
    if (error) { toast(errText(error), 'error'); setRolling(false); busy.current = false; return }
    fx.roll()
    setRollKey((k) => k + 1)
    apply(data as Game)
    setTimeout(() => { setRolling(false); busy.current = false }, ROLL_MS)
  }

  const toggle = (i: number) => {
    if (!game || !myTurn) return
    const h = held.map((x, j) => (j === i ? !x : x))
    setHeld(h)
    fx.hold()
    chRef.current?.send({ type: 'broadcast', event: 'held', payload: { held: h } })
    clearTimeout(heldTimer.current)
    heldTimer.current = setTimeout(() => { supabase.rpc('set_held', { p_game: game.id, p_held: h }) }, 400)
  }

  const score = async (c: Category) => {
    if (!game || busy.current) return
    busy.current = true
    setPending(true)
    const { data, error } = await supabase.rpc('score_category', { p_game: game.id, p_cat: c })
    busy.current = false
    setPending(false)
    if (error) { toast(errText(error), 'error'); return }
    const g = data as Game
    if ((g.last_move?.points ?? 0) > 0) fx.score(); else fx.zero()
    apply(g)
    loadPlayers()
  }

  const forfeit = async () => {
    setMenu(false)
    const { error } = await supabase.rpc('forfeit_game', { p_game: game!.id })
    if (error) toast(errText(error), 'error')
    else if (game!.status === 'waiting' || game!.mode === 'solo') nav('/')
  }
  const rematch = async () => {
    const { data, error } = await supabase.rpc('rematch', { p_game: game!.id })
    if (error) { toast(errText(error), 'error'); return }
    nav(`/game/${data}`)
  }
  const sendEmoji = (e: string) => {
    chRef.current?.send({ type: 'broadcast', event: 'emoji', payload: { e } })
    flyEmoji(e, true)
    setMenu(false)
  }

  if (err) return <div className="h-dvh grid place-items-center text-center px-8"><div><div className="text-5xl mb-3">🤷</div><div className="font-bold">{err}</div><button onClick={() => nav('/')} className="mt-4 underline">Zur Startseite</button></div></div>
  if (!game || players.length === 0) return <div className="h-dvh grid place-items-center"><Spinner /></div>

  const opp = players.find((p) => p.user_id !== me)
  const views: PlayerView[] = players.map((p) => ({
    id: p.user_id,
    name: p.user_id === me ? 'Du' : p.profiles?.display_name ?? '?',
    scores: p.scores,
    bonus: p.kniffel_bonus,
    dice: resolveDice(p.profiles?.dice),
    cup: p.profiles?.cup ?? 'hertha',
    level: levelFor(p.profiles?.xp ?? 0),
    online: p.user_id !== me && game.mode === 'duel' ? online.has(p.user_id) : undefined,
  }))

  if (game.status === 'waiting') return <WaitingRoom game={game} onCancel={forfeit} />

  const top = (
    <TopBar
      back="/"
      title={<span className="text-base">{game.mode === 'solo' ? 'Solo-Training' : `vs ${opp?.profiles?.display_name ?? '…'}`}</span>}
      right={
        <button type="button" aria-label="Menü" data-testid="menu" onClick={() => setMenu(true)} className="h-10 px-3 rounded-full glass font-black">
          {game.mode === 'duel' ? '😎' : '⋯'}
        </button>
      }
    />
  )

  const bannerEl = (
    <AnimatePresence>
      {banner && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-xl bg-cyan/15 border border-cyan/40 px-3 py-1.5 text-sm font-semibold text-center">
          {banner}
        </motion.div>
      )}
    </AnimatePresence>
  )

  return (
    <>
      <GameView
        players={views}
        currentId={game.current_player}
        canAct={myTurn && !pending}
        busy={pending || rolling}
        dice={game.dice}
        held={held}
        rollNo={game.roll_no}
        rollKey={rollKey}
        rolling={rolling}
        rules={{ ...DEFAULT_RULES, ...game.rules }}
        round={game.round}
        onToggleHold={toggle}
        onRoll={roll}
        onScore={score}
        top={top}
        banner={bannerEl}
        waitingText={game.status === 'finished' ? 'Spiel vorbei' : `${opp?.profiles?.display_name ?? 'Gegner'} ist dran`}
        onChat={game.mode === 'duel' ? () => setMenu(true) : undefined}
      />

      {/* Fliegende Emojis */}
      <div className="fixed inset-0 pointer-events-none z-40 overflow-hidden">
        <AnimatePresence>
          {flying.map((f) => (
            <motion.div
              key={f.id}
              initial={{ y: '70dvh', x: f.mine ? '70vw' : '15vw', opacity: 0, scale: 0.5 }}
              animate={{ y: '20dvh', opacity: [0, 1, 1, 0], scale: [0.5, 2.2, 2, 1.6], rotate: f.mine ? 15 : -15 }}
              transition={{ duration: 2, ease: 'easeOut' }}
              className="absolute text-5xl"
            >
              {f.e}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)} title={game.mode === 'duel' ? 'Reaktion senden' : 'Menü'}>
        {game.mode === 'duel' && (
          <div className="grid grid-cols-4 gap-2 mb-4">
            {EMOJIS.map((e) => (
              <motion.button key={e} whileTap={{ scale: 0.85 }} onClick={() => sendEmoji(e)} className="glass rounded-2xl h-16 text-3xl">{e}</motion.button>
            ))}
          </div>
        )}
        {game.status === 'playing' && (
          <button onClick={forfeit} data-testid="forfeit" className="w-full h-12 rounded-2xl border border-loss/50 text-loss font-bold">
            {game.mode === 'solo' ? 'Training abbrechen' : 'Aufgeben 🏳️'}
          </button>
        )}
      </Sheet>

      <AnimatePresence>
        {(game.status === 'finished' || game.status === 'aborted') && (
          <GameOver game={game} players={players} me={me} onRematch={rematch} onHome={() => nav('/')} />
        )}
      </AnimatePresence>
    </>
  )
}

function WaitingRoom({ game, onCancel }: { game: Game; onCancel: () => void }) {
  const { profile } = useAuth()
  const toast = useToast()
  const url = `${location.origin}${location.pathname}#/join/${game.code}`
  const text = `🎲 Kniffel-Duell! Komm rein: ${url} (Code ${game.code})`
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Kniffel-Duell', text })
      else { await navigator.clipboard.writeText(text); toast('Link kopiert 📋', 'good') }
    } catch { /* abgebrochen */ }
  }
  return (
    <div className="h-dvh max-w-md mx-auto flex flex-col">
      <TopBar back="/" title="Warte auf deinen Kumpel" />
      <div className="flex-1 flex flex-col items-center justify-center px-6 gap-6 text-center">
        <Cup id={profile!.cup} size={110} shaking />
        <div>
          <div className="text-sm text-muted font-semibold">Spielcode</div>
          <div className="font-mono font-black text-7xl tracking-[.15em] text-glow" data-testid="game-code">{game.code}</div>
        </div>
        <p className="text-muted text-sm">Dein Kumpel gibt den Code auf der Startseite ein – oder öffnet einfach den Link. Sobald er drin ist, geht’s los.</p>
        <div className="w-full flex flex-col gap-2">
          <motion.button whileTap={{ scale: 0.97 }} onClick={share} className="h-14 rounded-2xl btn-white font-black text-lg">Link teilen</motion.button>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="h-14 rounded-2xl bg-[#25d366] text-[#053d1c] font-black text-lg grid place-items-center">
            Per WhatsApp schicken
          </a>
          <button onClick={onCancel} className="h-12 text-muted font-semibold">Abbrechen</button>
        </div>
      </div>
    </div>
  )
}

function GameOver({ game, players, me, onRematch, onHome }: { game: Game; players: GamePlayer[]; me: string; onRematch: () => void; onHome: () => void }) {
  const sorted = [...players].sort((a, b) => b.total - a.total)
  const won = game.winner === me
  const mine = players.find((p) => p.user_id === me)
  const draw = game.mode === 'duel' && game.status === 'finished' && !game.winner
  const title = game.status === 'aborted' ? 'Abgebrochen' : game.mode === 'solo' ? 'Training vorbei' : draw ? 'Unentschieden!' : won ? 'SIEG! 🏆' : 'Verloren 😤'
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 bg-night/85 backdrop-blur-md grid place-items-center px-6">
      <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', damping: 15 }} className="w-full max-w-sm glass rounded-[28px] p-6 text-center">
        <div className={`text-4xl font-black italic ${won ? 'text-gold' : ''}`} data-testid="result-title">{title}</div>
        {game.last_move?.type === 'forfeit' && <div className="text-sm text-muted mt-1">{game.last_move.by === me ? 'Du hast aufgegeben' : 'Gegner hat aufgegeben'}</div>}
        <div className="flex flex-col gap-2 mt-5">
          {sorted.map((p, i) => {
            const t = totals(p.scores, p.kniffel_bonus)
            return (
              <div key={p.user_id} className={`rounded-2xl p-3 flex items-center gap-3 ${i === 0 && !draw ? 'bg-gold/15 border border-gold/40' : 'bg-white/5'}`}>
                <span className="text-xl">{i === 0 && !draw ? '👑' : '🎲'}</span>
                <span className="flex-1 text-left font-bold">{p.user_id === me ? 'Du' : p.profiles?.display_name}</span>
                <span className="text-[11px] text-muted">{t.bonus ? 'Bonus ✓' : ''}</span>
                <span className="font-mono text-2xl font-black">{p.total}</span>
              </div>
            )
          })}
        </div>
        {mine?.reward && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="mt-4 rounded-2xl bg-white/5 p-3 flex justify-center gap-6" data-testid="reward">
            <div><div className="text-2xl font-black text-gold">+{fmt(mine.reward.coins)}</div><div className="text-[11px] text-muted font-bold">COINS</div></div>
            <div><div className="text-2xl font-black text-cyan">+{fmt(mine.reward.xp)}</div><div className="text-[11px] text-muted font-bold">XP</div></div>
            {mine.reward.levelUp ? <div><div className="text-2xl font-black text-win">Lvl {mine.reward.levelUp}</div><div className="text-[11px] text-muted font-bold">+{mine.reward.levelBonus} BONUS</div></div> : null}
          </motion.div>
        )}
        {mine?.reward?.note && <div className="text-xs text-muted mt-2">Keine Coins: {mine.reward.note}</div>}
        <div className="flex flex-col gap-2 mt-6">
          {game.status === 'finished' && (
            <motion.button whileTap={{ scale: 0.97 }} onClick={onRematch} data-testid="rematch" className="h-14 rounded-2xl btn-primary font-black text-lg">
              {game.rematch_id ? 'Zur Revanche ➜' : game.mode === 'solo' ? 'Nochmal' : 'Revanche 🔁'}
            </motion.button>
          )}
          <button onClick={onHome} className="h-12 rounded-2xl bg-white/10 font-bold">Startseite</button>
        </div>
      </motion.div>
    </motion.div>
  )
}
