import { ShareResult } from '../components/chat/parts'
import { Portrait } from '../components/Avatar'
import { QuitButton, QuitInfo, QuitSheet, quitGame } from '../components/Quit'
import { liveOk, onLive } from '../lib/live'
import { useSecret } from '../lib/secret'
import { GameMenu } from '../components/GameMenu'
import { RoundSecret } from '../components/ZettelSettings'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useAuth } from '../lib/auth'
import { errText, rpcT, supabase } from '../lib/supabase'
import type { Game, GamePlayer, Profile } from '../lib/types'
import { GameView, PlayerView } from '../components/GameView'
import { hasSoelden } from '../lib/song'
import { RewardCard } from '../components/Reward'
import { PhraseRow } from '../components/GameChat'
import { Sheet, Spinner, TopBar, useToast } from '../components/ui'
import { resolveDice } from '../lib/cosmetics'
import { Category, kit, noDice, noHold, totals } from '../lib/scoring'
import { fx } from '../lib/fx'
import { fmt, levelFor } from '../lib/levels'
import { Cup } from '../components/Cup'

const EMOJIS = ['🔥', '😂', '😤', '🍀', '👏', '💀', '🥶', '🐻']
const PHRASES = ['Na warte! 😤', 'Glück gehabt 🍀', 'Ha Ho He! 💙', 'GG 🤝', 'Mach hinne ⏳', 'Krasser Wurf 🔥', 'Das war knapp 😅', 'Revanche? 🔁']
const ROLL_MS = 900

export function OnlineGame() {
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const me = profile!.id
  const nav = useNavigate()
  const toast = useToast()

  const [game, setGame] = useState<Game | null>(null)
  const secret = useSecret(game?.rules)
  const [players, setPlayers] = useState<GamePlayer[]>([])
  const [err, setErr] = useState('')
  const [rolling, setRolling] = useState(false)
  const [pending, setPending] = useState(false)
  const [rollKey, setRollKey] = useState(0)
  const [held, setHeld] = useState<boolean[]>(noHold())
  const [banner, setBanner] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const [quit, setQuit] = useState<QuitInfo | null>(null)
  const [online, setOnline] = useState<Set<string>>(new Set())
  const [flying, setFlying] = useState<{ id: number; e: string; mine: boolean }[]>([])
  const [chats, setChats] = useState<{ id: number; name: string; text: string; mine: boolean }[]>([])
  const [msg, setMsg] = useState('')
  const gameRef = useRef<Game | null>(null)
  const chRef = useRef<RealtimeChannel | null>(null)
  const busy = useRef(false)
  const heldTimer = useRef<ReturnType<typeof setTimeout>>()
  const lastEvent = useRef(Date.now())
  const [conn, setConn] = useState<'ok' | 'bad'>('ok')

  const loadPlayers = useCallback(async () => {
    const { data } = await supabase.from('game_players').select('*, profiles(*)').eq('game_id', id!).order('seat')
    if (!data) return
    const fresh = data as GamePlayer[]
    setPlayers((old) => {
      if (!busy.current) return fresh
      const mine = old.find((p) => p.user_id === me)
      return mine ? fresh.map((p) => (p.user_id === me ? { ...p, dice: mine.dice, roll_no: mine.roll_no } : p)) : fresh
    })
  }, [id, me])

  const showBanner = (t: string) => {
    setBanner(t)
    setTimeout(() => setBanner((b) => (b === t ? null : b)), 2800)
  }

  /** Neuer Spielstand vom Server (eigener Zug oder Realtime). */
  const apply = useCallback((g: Game, fromRealtime = false) => {
    // Eigener Wurf kommt auch per Realtime – die RPC-Antwort ist dann maßgeblich
    if (fromRealtime && busy.current && g.last_move?.by === me) return
    const prev = gameRef.current
    if (prev && fromRealtime && new Date(g.updated_at) <= new Date(prev.updated_at)) return
    gameRef.current = g
    const isNewRoll = prev && g.roll_no > 0 && (g.roll_no !== prev.roll_no || g.current_player !== prev.current_player) && g.last_move?.type === 'roll'
    if (fromRealtime && isNewRoll && g.last_move?.by !== me) {
      // Gegner hat gewürfelt → erst einsammeln + schütteln, dann auskippen
      setRolling(true)
      if (g.roll_no > 1) setHeld(g.held) // Gehaltene bleiben liegen, während der Rest in den Becher wandert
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
      if (g.current_player === me && g.status === 'playing' && g.mode !== 'async') fx.turn()
      if (g.last_move?.type === 'score' && g.last_move.by !== me) {
        const pl = playersRef.current.find((p) => p.user_id === g.last_move!.by)
        showBanner(`${pl?.profiles?.display_name ?? 'Gegner'}: ${kit(g.rules).labels[g.last_move.cat as Category]} → ${g.last_move.points}${g.last_move.bonus ? ` +${g.last_move.bonus}` : ''}`)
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
    ch.on('broadcast', { event: 'held' }, ({ payload }) => {
        if (gameRef.current?.current_player !== me) setHeld(payload.held)
      })
      .on('broadcast', { event: 'emoji' }, ({ payload }) => flyEmoji(payload.e, false))
      .on('broadcast', { event: 'chat' }, ({ payload }) => showChat(String(payload.name ?? '?'), String(payload.text ?? ''), false))
      .on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(ch.presenceState()))))
      .subscribe(async (s) => {
        setConn(s === 'SUBSCRIBED' ? 'ok' : 'bad')
        if (s === 'SUBSCRIBED') {
          await ch.track({ at: Date.now() })
          // Nach (Re-)Connect frisch laden, falls etwas verpasst wurde
          const { data } = await supabase.from('games').select('*').eq('id', id!).maybeSingle()
          if (data && alive) apply(data as Game)
          loadPlayers()
        }
      })
    const off = onLive((e) => {
      if (!e) return // Neu verbunden: der Spielkanal unten lädt selbst frisch
      if (e.table === 'games' && e.row.id === id) { lastEvent.current = Date.now(); apply(e.row as unknown as Game, true) }
      if (e.table !== 'game_players' || e.row.game_id !== id) return
      lastEvent.current = Date.now()
      const row = e.row as unknown as GamePlayer
      const old = playersRef.current.find((p) => p.user_id === row.user_id)
      if (e.op !== 'UPDATE' || !old) { loadPlayers(); return }
      if (row.user_id !== me && gameRef.current?.mode === 'async' && gameRef.current.status === 'playing') {
        const all = kit(gameRef.current.rules).cats.length
        if (Object.keys(row.scores ?? {}).length === all && Object.keys(old.scores ?? {}).length < all) toast('Dein Gegner ist fertig – jetzt du! ⏳', 'good')
      }
      setPlayers((ps) => ps.map((p) => (p.user_id !== row.user_id ? p : { ...p, ...row, ...(p.user_id === me && busy.current ? { dice: p.dice, roll_no: p.roll_no, held: p.held } : {}) })))
    })
    chRef.current = ch
    const onVis = () => { if (document.visibilityState === 'visible') { supabase.from('games').select('*').eq('id', id!).maybeSingle().then(({ data }) => data && apply(data as Game)); loadPlayers() } }
    document.addEventListener('visibilitychange', onVis)
    // Sicherheitsnetz: Wenn Realtime schweigt, selbst nachfragen (schlechtes Netz, Funkloch)
    const poll = setInterval(async () => {
      const g = gameRef.current
      if (!g || document.visibilityState !== 'visible' || busy.current) return
      if (g.status === 'finished' || g.status === 'aborted') return
      if (Date.now() - lastEvent.current < (liveOk() ? 15_000 : 3500)) return
      const { data, error } = await supabase.from('games').select('*').eq('id', id!).maybeSingle()
      if (!alive) return
      if (error) { setConn('bad'); return }
      if (data && new Date((data as Game).updated_at) > new Date(g.updated_at)) { apply(data as Game, true); loadPlayers() }
      lastEvent.current = Date.now()
    }, 3000)
    const onOff = () => setConn(navigator.onLine ? 'ok' : 'bad')
    window.addEventListener('online', onOff); window.addEventListener('offline', onOff)
    return () => {
      alive = false; off(); supabase.removeChannel(ch); clearInterval(poll)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('online', onOff); window.removeEventListener('offline', onOff)
    }
  }, [id, me, apply, loadPlayers])

  /** Chat: nur live per Broadcast, nichts wird gespeichert – Blase verschwindet nach ein paar Sekunden */
  const showChat = (name: string, text: string, mine: boolean) => {
    const t = text.trim().slice(0, 80)
    if (!t) return
    const cid = Date.now() + Math.random()
    setChats((c) => [...c.slice(-3), { id: cid, name, text: t, mine }])
    if (!mine) fx.hold()
    setTimeout(() => setChats((c) => c.filter((x) => x.id !== cid)), 5000)
  }
  const sendChat = (text: string) => {
    const t = text.trim().slice(0, 80)
    if (!t) return
    chRef.current?.send({ type: 'broadcast', event: 'chat', payload: { name: profile!.display_name, text: t } })
    showChat('Du', t, true)
    setMsg('')
    setMenu(false)
  }
  const flyEmoji = (e: string, mine: boolean) => {
    const fid = Date.now() + Math.random()
    setFlying((f) => [...f, { id: fid, e, mine }])
    setTimeout(() => setFlying((f) => f.filter((x) => x.id !== fid)), 2200)
  }

  const isAsync = game?.mode === 'async'
  const mine = players.find((p) => p.user_id === me)
  const fields = kit(game?.rules).cats.length
  const myFilled = Object.keys(mine?.scores ?? {}).length
  const myTurn = game?.status === 'playing' && (isAsync ? myFilled < fields : game.current_player === me)

  // Gegen Kalle: er zieht auf dem Server, das Handy stößt jeden Schritt im Takt der Würfel an
  const kalle = game?.mode === 'solo' && game.status === 'playing' && game.current_player !== me
  const rollNo = game?.roll_no ?? 0, stamp = game?.updated_at
  useEffect(() => {
    if (!kalle) return
    let stop = false, t: ReturnType<typeof setTimeout>
    const step = async () => {
      if (document.visibilityState !== 'visible') { t = setTimeout(step, 1000); return }
      const { data } = await supabase.rpc('kniffel_bot_step', { p_game: id })
      if (stop) return
      if (data !== 'wait') {
        const { data: g } = await supabase.from('games').select('*').eq('id', id!).maybeSingle()
        if (stop) return
        if (g) { apply(g as Game, true); if ((g as Game).last_move?.type === 'score') loadPlayers() }
      }
      t = setTimeout(step, data === 'wait' ? 400 : 2500)
    }
    t = setTimeout(step, rollNo ? 1700 : 1200)
    return () => { stop = true; clearTimeout(t) }
  }, [kalle, rollNo, stamp, id, apply, loadPlayers])

  /** Stand komplett neu vom Server holen (nach Netzproblem) */
  const resync = async () => {
    const { data } = await supabase.from('games').select('*').eq('id', id!).maybeSingle()
    if (data) { gameRef.current = null; apply(data as Game) }
    await loadPlayers()
  }

  const roll = async () => {
    if (!game || busy.current || !myTurn) return
    busy.current = true
    setRolling(true)
    clearTimeout(heldTimer.current) // die Auswahl geht mit dem Wurf mit, ein später Nachzügler darf sie nicht mehr ändern
    fx.shake()
    const t0 = Date.now()
    const rn = isAsync ? mine?.roll_no ?? 0 : game.roll_no
    const { data, error } = isAsync
      ? await rpcT<GamePlayer>('async_roll', { p_game: game.id, p_held: rn === 0 ? null : held })
      : await rpcT<Game>('roll_dice', { p_game: game.id, p_held: rn === 0 ? null : held })
    const wait = Math.max(0, 800 - (Date.now() - t0)) // Becher darf schütteln
    await new Promise((r) => setTimeout(r, wait))
    if (error) {
      toast(errText(error), 'error'); setRolling(false); busy.current = false
      if (error.network) { setConn('bad'); resync() }
      return
    }
    fx.roll()
    setRollKey((k) => k + 1)
    if (isAsync) {
      const row = data as GamePlayer
      setPlayers((ps) => ps.map((p) => (p.user_id === me ? { ...p, dice: row.dice, roll_no: row.roll_no, held: row.held } : p)))
      setHeld(row.held ?? noHold(game.rules))
    } else apply(data as Game)
    setConn('ok')
    setTimeout(() => { setRolling(false); busy.current = false }, ROLL_MS)
  }

  const toggle = (i: number) => {
    if (!game || !myTurn) return
    const h = held.map((x, j) => (j === i ? !x : x))
    setHeld(h)
    fx.hold()
    if (isAsync) return
    chRef.current?.send({ type: 'broadcast', event: 'held', payload: { held: h } })
    clearTimeout(heldTimer.current)
    heldTimer.current = setTimeout(() => { supabase.rpc('set_held', { p_game: game.id, p_held: h }) }, 400)
  }

  const score = async (c: Category) => {
    if (!game || busy.current) return
    busy.current = true
    setPending(true)
    const before = mine?.total ?? 0
    const { data, error } = isAsync
      ? await rpcT<GamePlayer>('async_score', { p_game: game.id, p_cat: c })
      : await rpcT<Game>('score_category', { p_game: game.id, p_cat: c })
    busy.current = false
    setPending(false)
    if (error) {
      toast(errText(error), 'error')
      if (error.network) { setConn('bad'); resync() }
      return
    }
    setConn('ok')
    if (isAsync) {
      const row = data as GamePlayer
      if (row.total > before) fx.score(); else fx.zero()
      setHeld(noHold(game.rules))
      const { data: g } = await supabase.from('games').select('*').eq('id', game.id).maybeSingle()
      if (g) apply(g as Game)
    } else {
      const g = data as Game
      if ((g.last_move?.points ?? 0) > 0) fx.score(); else fx.zero()
      apply(g)
    }
    loadPlayers()
  }

  const setRoundSecret = async (on: boolean) => {
    const { data, error } = await rpcT<Game>('game_secret', { p_game: game!.id, p_on: on })
    if (error) { toast(errText(error), 'error'); return false }
    if (gameRef.current) apply({ ...gameRef.current, rules: data!.rules })
    return true
  }
  const forfeit = async () => {
    const { error } = await supabase.rpc('forfeit_game', { p_game: game!.id })
    if (error) toast(errText(error), 'error')
    else if (game!.status === 'waiting' || game!.mode === 'solo') nav('/')
    else if (players.filter((p) => !p.forfeited).length > 2) { toast('Du hast aufgegeben – die anderen spielen weiter 🏳️'); nav('/') }
  }
  const quitDone = () => {
    if (game!.mode === 'solo' || players.filter((p) => !p.forfeited).length > 2) { toast('Partie abgebrochen'); nav('/') } else resync()
  }
  const startGame = async () => {
    const { error } = await supabase.rpc('start_game', { p_game: game!.id })
    if (error) toast(errText(error), 'error')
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
    soelden: hasSoelden(p.profiles),
    level: levelFor(p.profiles?.xp ?? 0),
    online: p.user_id !== me && game.mode !== 'solo' ? online.has(p.user_id) : undefined,
    hidden: isAsync && p.user_id !== me && game.status === 'playing' && myFilled < fields,
    forfeited: p.forfeited,
  }))
  const curName = players.find((p) => p.user_id === game.current_player)?.profiles?.display_name ?? 'Gegner'
  const group = players.length > 2

  if (game.status === 'waiting') return <WaitingRoom game={game} players={players} me={me} onCancel={forfeit} onStart={startGame} />

  const top = (
    <TopBar
      back="/"
      title={<span className="text-base">{game.mode === 'solo' ? opp ? `${game.rules.variant === 'six' ? '6er · ' : ''}vs ${opp.profiles?.display_name}` : `Solo${game.rules.variant === 'six' ? ' · 6er-Kniffel' : '-Training'}` : `${game.rules.variant === 'six' ? '6er · ' : ''}${isAsync ? '⏳' : '🔴'} ${group ? `${players.length}er-Runde` : `vs ${opp?.profiles?.display_name ?? '…'}`}`}</span>}
      right={
        <div className="flex gap-1.5">
          {game.status === 'playing' && !mine?.forfeited && <QuitButton onClick={() => setQuit(quitGame(game, players, me))} />}
          <GameMenu six={game.rules.variant === 'six'}>{(close) => game.status === 'playing' && <>
            {opp && <div className="glass rounded-2xl px-4"><RoundSecret rules={game.rules} boss={game.created_by === me} by={players.find((p) => p.user_id === game.created_by)?.profiles?.display_name} onSet={setRoundSecret} /></div>}
            {!mine?.forfeited && <button type="button" onClick={() => { close(); forfeit() }} data-testid="forfeit" className="w-full h-12 rounded-2xl border border-loss/50 text-loss font-bold">
              {game.mode === 'solo' ? 'Partie abbrechen' : 'Aufgeben 🏳️'}
            </button>}
          </>}</GameMenu>
        </div>
      }
    />
  )

  const bannerEl = (
    <AnimatePresence>
      {conn === 'bad' && (
        <motion.div key="conn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} data-testid="conn-bad"
          className="mb-1 rounded-xl bg-loss/20 border border-loss/50 px-3 py-1 text-xs font-bold text-center">📶 Verbindung wackelt – wird automatisch wiederhergestellt…</motion.div>
      )}
      {banner && (
        <motion.div key="b" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-xl bg-cyan/15 border border-cyan/40 px-3 py-1.5 text-sm font-semibold text-center">
          {banner}
        </motion.div>
      )}
    </AnimatePresence>
  )

  return (
    <>
      <GameView
        players={views}
        currentId={isAsync ? me : game.current_player}
        canAct={myTurn && !pending}
        busy={pending || rolling}
        dice={isAsync ? mine?.dice ?? noDice(game.rules) : game.dice}
        held={held}
        rollNo={isAsync ? mine?.roll_no ?? 0 : game.roll_no}
        rollKey={rollKey}
        rolling={rolling}
        rules={game.rules}
        over={game.status !== 'playing'}
        round={isAsync ? myFilled + 1 : game.round}
        onToggleHold={toggle}
        onRoll={roll}
        onScore={score}
        top={top}
        banner={bannerEl}
        waitingText={game.status === 'finished' ? 'Spiel vorbei' : isAsync ? 'Fertig ✓' : `${curName} ist dran`}
        onChat={game.mode !== 'solo' ? () => setMenu(true) : undefined}
      />

      {/* Chat-Blasen (flüchtig) */}
      <div className="fixed inset-x-0 z-[45] pointer-events-none flex flex-col gap-1.5 px-3 max-w-md mx-auto" style={{ top: 'calc(var(--safe-top) + 58px)' }} data-testid="chat-bubbles">
        <AnimatePresence>
          {chats.map((c) => (
            <motion.div key={c.id} layout initial={{ opacity: 0, y: -10, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              className={`max-w-[80%] rounded-2xl px-3 py-2 shadow-xl text-sm font-semibold ${c.mine ? 'self-end bg-hertha-light text-white rounded-br-md' : 'self-start bg-white text-navy rounded-bl-md'}`}>
              {!c.mine && <div className="text-[10px] font-black text-hertha">{c.name}</div>}
              {c.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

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

      <QuitSheet info={quit} onClose={() => setQuit(null)} onDone={quitDone} />
      <Sheet open={menu} onClose={() => setMenu(false)} title="Nachricht & Reaktion">
        {game.mode !== 'solo' && (
          <form onSubmit={(e) => { e.preventDefault(); sendChat(msg) }} className="mb-3">
            <div className="flex gap-2">
              <input value={msg} onChange={(e) => setMsg(e.target.value.slice(0, 80))} placeholder="Nachricht…" maxLength={80}
                data-testid="chat-input" enterKeyHint="send"
                className="flex-1 min-w-0 h-12 rounded-2xl glass px-4 font-semibold outline-none focus:ring-2 ring-cyan" />
              <button disabled={!msg.trim()} data-testid="chat-send" className="h-12 px-4 rounded-2xl btn-primary font-black disabled:opacity-40">Senden</button>
            </div>
            <PhraseRow onSend={sendChat} phrases={PHRASES} />
            <div className="text-[10px] text-muted mt-1.5">Nachrichten werden nicht gespeichert – sie ploppen nur kurz beim anderen auf.</div>
          </form>
        )}
        {game.mode !== 'solo' && (
          <div className="grid grid-cols-4 gap-2 mb-4">
            {EMOJIS.map((e) => (
              <motion.button key={e} whileTap={{ scale: 0.85 }} onClick={() => sendEmoji(e)} className="glass rounded-2xl h-16 text-3xl">{e}</motion.button>
            ))}
          </div>
        )}
      </Sheet>

      <AnimatePresence>
        {isAsync && game.status === 'playing' && myFilled === fields && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 bg-night/92 grid place-items-center px-6" data-testid="async-done">
            <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-sm glass rounded-[28px] p-6 text-center">
              <div className="text-5xl mb-2">⏳</div>
              <div className="text-3xl font-black italic">Fertig!</div>
              {secret ? <div className="mt-2 text-muted">Dein Ergebnis bleibt geheim, bis alle fertig sind 🤫</div> : <>
                <div className="mt-2 text-muted">Du hast</div>
                <div className="font-mono font-black text-5xl text-gold">{mine?.total ?? 0}</div>
                <div className="text-muted">Punkte</div>
              </>}
              <div className="mt-4 rounded-2xl bg-white/5 p-3 text-sm">
                {players.filter((p) => p.user_id !== me).map((p) => (
                  <div key={p.user_id}><b>{p.profiles?.display_name}</b>: {p.forfeited ? 'aufgegeben 🏳️' : `${Object.keys(p.scores ?? {}).length}/${fields} Felder`}</div>
                ))}
                <div className="mt-1 text-muted">Sobald alle fertig sind, gibt’s die Auflösung – hier und auf der Startseite.</div>
              </div>
              <button onClick={() => nav('/')} className="w-full h-14 mt-5 rounded-2xl btn-primary font-black text-lg">Zur Startseite</button>
            </motion.div>
          </motion.div>
        )}
        {(game.status === 'finished' || game.status === 'aborted') && (
          <GameOver game={game} players={players} me={me} onRematch={rematch} onHome={() => nav('/')} />
        )}
      </AnimatePresence>
    </>
  )
}

function WaitingRoom({ game, players, me, onCancel, onStart }: { game: Game; players: GamePlayer[]; me: string; onCancel: () => void; onStart: () => void }) {
  const { profile } = useAuth()
  const toast = useToast()
  const url = `${location.origin}${location.pathname}#/join/${game.code}`
  const group = game.max_players > 2
  const text = `🎲 ${game.rules.variant === 'six' ? '6er-' : ''}Kniffel-${group ? 'Runde' : 'Duell'}! Komm rein: ${url}`
  const isHost = game.created_by === me
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Kniffel', text })
      else { await navigator.clipboard.writeText(text); toast('Link kopiert 📋', 'good') }
    } catch { /* abgebrochen */ }
  }
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      <TopBar back="/" title={group ? `Warteraum · ${players.length}/${game.max_players}` : 'Warte auf deinen Kumpel'} />
      <div className="flex-1 flex flex-col items-center justify-center px-6 gap-5 text-center pb-safe">
        <Cup id={profile!.cup} size={group ? 80 : 110} shaking />
        {group && (
          <div className="w-full glass rounded-2xl p-3 flex flex-col gap-1.5" data-testid="lobby">
            {Array.from({ length: game.max_players }, (_, i) => players[i]).map((p, i) => (
              <div key={i} className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${p ? 'bg-white/8' : 'border border-dashed border-white/15'}`}>
                <span className={`relative w-9 h-9 rounded-full grid place-items-center text-sm font-black ${p ? 'bg-hertha' : 'bg-white/5 text-muted'}`}>{p ? <Portrait id={p.user_id} name={p.profiles?.display_name} /> : i + 1}</span>
                <span className={`flex-1 text-left text-sm font-bold ${p ? '' : 'text-muted font-normal'}`}>
                  {p ? `${p.profiles?.display_name}${p.user_id === game.created_by ? ' 👑' : ''}${p.user_id === me ? ' (du)' : ''}` : 'frei …'}
                </span>
              </div>
            ))}
          </div>
        )}
        <p className="text-muted text-sm">
          {group ? (isHost ? 'Schick den Link rum. Du kannst starten, sobald mindestens einer drin ist – bei vollem Tisch geht’s automatisch los.' : 'Warte, bis der Gastgeber startet …')
            : 'Schick deinem Kumpel den Link. Sobald er drin ist, geht’s los.'}
        </p>
        <div className="w-full flex flex-col gap-2">
          {group && isHost && (
            <motion.button whileTap={{ scale: 0.97 }} disabled={players.length < 2} onClick={onStart} data-testid="start-game"
              className="h-14 rounded-2xl btn-gold font-black text-lg disabled:opacity-40">
              {players.length < 2 ? 'Warte auf Mitspieler …' : `Jetzt starten (${players.length} Spieler)`}
            </motion.button>
          )}
          <motion.button whileTap={{ scale: 0.97 }} onClick={share} data-testid="share-link" data-code={game.code} className="h-14 rounded-2xl btn-white font-black text-lg">Link teilen</motion.button>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="h-14 rounded-2xl bg-[#25d366] text-[#053d1c] font-black text-lg grid place-items-center">
            Per WhatsApp schicken
          </a>
          <button onClick={onCancel} className="h-12 text-muted font-semibold">{isHost ? 'Abbrechen' : 'Verlassen'}</button>
        </div>
      </div>
    </div>
  )
}

function GameOver({ game, players, me, onRematch, onHome }: { game: Game; players: GamePlayer[]; me: string; onRematch: () => void; onHome: () => void }) {
  const sorted = [...players].sort((a, b) => b.total - a.total)
  const won = game.winner === me
  const mine = players.find((p) => p.user_id === me)
  const kalle = game.mode === 'solo' && players.length > 1 // gegen den Bot
  const draw = (game.mode === 'duel' || kalle) && game.status === 'finished' && !game.winner
  const rank = sorted.findIndex((p) => p.user_id === me) + 1
  const title = game.status === 'aborted' ? 'Abgebrochen' : game.mode === 'solo' && !kalle ? 'Training vorbei' : draw ? 'Unentschieden!' : won ? 'SIEG! 🏆'
    : players.length > 2 && !mine?.forfeited ? `Platz ${rank} von ${players.length}` : 'Verloren 😤'
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 bg-night/92 grid place-items-center px-6 overflow-y-auto">
      <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', damping: 15 }} className="w-full max-w-sm glass rounded-[28px] p-6 my-6 text-center">
        <div className={`text-4xl font-black italic ${won ? 'text-gold' : ''}`} data-testid="result-title">{title}</div>
        {game.last_move?.type === 'forfeit' && <div className="text-sm text-muted mt-1">{game.last_move.by === me ? 'Du hast aufgegeben' : 'Gegner hat aufgegeben'}</div>}
        <div className="flex flex-col gap-2 mt-5">
          {sorted.map((p, i) => {
            const t = totals(p.scores, p.kniffel_bonus, game.rules)
            return (
              <div key={p.user_id} className={`rounded-2xl p-3 flex items-center gap-3 ${i === 0 && !draw ? 'bg-gold/15 border border-gold/40' : 'bg-white/5'}`}>
                <span className="text-xl">{p.forfeited ? '🏳️' : i === 0 && !draw ? '👑' : i === 1 ? '🥈' : i === 2 ? '🥉' : '🎲'}</span>
                <span className="flex-1 text-left font-bold">{p.user_id === me ? 'Du' : p.profiles?.display_name}</span>
                <span className="text-[11px] text-muted">{t.bonus ? 'Bonus ✓' : ''}</span>
                <span className="font-mono text-2xl font-black">{p.total}</span>
              </div>
            )
          })}
        </div>
        {mine?.reward && <RewardCard r={mine.reward} />}
        {mine?.reward?.note && <div className="text-xs text-muted mt-2">Keine Coins: {mine.reward.note}</div>}
        <div className="flex flex-col gap-2 mt-6">
          {game.status === 'finished' && (
            <motion.button whileTap={{ scale: 0.97 }} onClick={onRematch} data-testid="rematch" className="h-14 rounded-2xl btn-primary font-black text-lg">
              {game.rematch_id ? 'Zur Revanche ➜' : game.mode === 'solo' && !kalle ? 'Nochmal' : 'Revanche 🔁'}
            </motion.button>
          )}
          {game.status === 'finished' && <ShareResult src="game" id={game.id} />}
          <button onClick={onHome} className="h-12 rounded-2xl bg-white/10 font-bold">Startseite</button>
        </div>
      </motion.div>
    </motion.div>
  )
}
