import { Portrait, FaceDot } from '../../components/Avatar'
import { QuitButton, QuitInfo, QuitSheet, quitMatch } from '../../components/Quit'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useAuth } from '../../lib/auth'
import { errText, supabase } from '../../lib/supabase'
import { Sheet, Spinner, TopBar, useToast } from '../../components/ui'
import { ShareResult } from '../../components/chat/parts'
import { RewardCard } from '../../components/Reward'
import { ChatPanel, useFlashChat } from '../../components/GameChat'
import { CoinIcon } from '../../components/Coins'
import { liveOk, onLive, soon } from '../../lib/live'
import { fx } from '../../lib/fx'
import { fmt } from '../../lib/levels'
import { GAMES, GameProps, Match, MatchPlayer, SEA_RULES, isSea, nameOfGame } from './types'
import { Ships } from './Ships'
import { Schocken } from './Schocken'
import { useLucky } from './lucky'
import { MauMau } from './MauMau'
import { Slf } from './Slf'
import { SlfRounds } from './SlfPoints'
import { Poker } from '../poker/Poker'
import { PokerResult } from '../poker/PokerResult'
import { RankingList } from '../poker/parts'
import { describe } from '../../games/poker/rules'

const COMPONENTS: Partial<Record<Match['game'], (p: GameProps) => JSX.Element>> = { ships: Ships, schocken: Schocken, maumau: MauMau, slf: Slf, poker: Poker }
export function registerGame(kind: Match['game'], c: (p: GameProps) => JSX.Element) { COMPONENTS[kind] = c }

export function MatchPage() {
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const me = profile!.id
  const nav = useNavigate()
  const toast = useToast()
  const [m, setM] = useState<Match | null>(null)
  const [players, setPlayers] = useState<MatchPlayer[]>([])
  const [priv, setPriv] = useState<Record<string, unknown>>({})
  const [err, setErr] = useState('')
  const [menu, setMenu] = useState(false)
  const [sure, setSure] = useState(false)
  const [quit, setQuit] = useState<QuitInfo | null>(null)
  useEffect(() => { if (!menu) setSure(false) }, [menu])
  const [ch, setCh] = useState<RealtimeChannel | null>(null)
  const [online, setOnline] = useState<Set<string>>(new Set())
  const lastSeen = useRef<string>('')
  const deadline = useRef<string | null>(null)
  const loadNr = useRef(0)
  const shownNr = useRef(0)
  const chat = useFlashChat(ch, profile!.display_name)
  const lucky = useLucky(ch, me, players)

  const load = useCallback(async () => {
    const nr = ++loadNr.current
    // Spiel + Mitspieler in EINER Abfrage: sonst kann das Spiel schon laufen, während der Gegner noch fehlt (weißer Bildschirm)
    const [{ data, error }, { data: pv }] = await Promise.all([
      supabase.from('matches').select('*, match_players(*, profiles(*))').eq('id', id!).order('seat', { referencedTable: 'match_players' }).maybeSingle(),
      supabase.from('match_private').select('data').eq('match_id', id!).eq('user_id', me).maybeSingle(),
    ])
    if (nr < shownNr.current) return // von einer neueren Antwort überholt
    if (error || !data) { setErr('Spiel nicht gefunden'); return }
    shownNr.current = nr
    const { match_players: ps, ...mm } = data as Match & { match_players: MatchPlayer[] }
    lastSeen.current = mm.updated_at
    deadline.current = mm.status === 'playing' ? mm.deadline : null
    setM((old) => {
      const n: Match = mm
      if (old && old.turn !== n.turn && n.turn === me && n.status === 'playing') fx.turn()
      if (old && old.status !== 'finished' && n.status === 'finished' && n.winners?.includes(me) && !isSea(n)) fx.win() // Seeschlacht jubelt selbst, erst nach den Einschlägen
      if (old && !old.rematch_id && n.rematch_id) toast('Revanche wartet! 🔁', 'good')
      return n
    })
    setPlayers(ps)
    setPriv(((pv as { data: Record<string, unknown> } | null)?.data) ?? {})
  }, [id, me, toast])

  useEffect(() => {
    load()
    const c = supabase.channel(`match-${id}`, { config: { presence: { key: me }, broadcast: { self: false } } })
    lucky.bind(chat.bind(c))
      .on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(c.presenceState()))))
      .subscribe(async (s) => { if (s === 'SUBSCRIBED') { await c.track({ at: Date.now() }); load() } })
    setCh(c)
    const again = soon(load)
    const off = onLive((e) => { if (!e || (e.table === 'matches' && e.row.id === id)) { asked = Date.now(); again() } })
    // Sicherheitsnetz + Zeitlimits: nur fragen, wenn eine Frist um ist, Live-Updates fehlen oder es lange still war
    let asked = Date.now()
    const poll = setInterval(async () => {
      if (document.visibilityState !== 'visible') return
      const due = deadline.current && Date.now() > new Date(deadline.current).getTime()
      if (!due && Date.now() - asked < (liveOk() ? 15_000 : 3000)) return
      asked = Date.now()
      await supabase.rpc('match_tick', { p_id: id })
      const { data } = await supabase.from('matches').select('updated_at').eq('id', id!).maybeSingle()
      if (data && (data as { updated_at: string }).updated_at !== lastSeen.current) load()
    }, 3000)
    return () => { off(); supabase.removeChannel(c); clearInterval(poll) }
  }, [id, me]) // eslint-disable-line react-hooks/exhaustive-deps

  const act = useCallback(async <T,>(fn: string, args: Record<string, unknown>): Promise<T | null> => {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) { toast(errText(error), 'error'); load(); return null }
    load()
    return data as T
  }, [toast, load])
  const rpc = useCallback(async <T,>(fn: string, args: Record<string, unknown>): Promise<T | null> => {
    const { data, error } = await supabase.rpc(fn, args)
    return error ? null : (data as T)
  }, [])

  // Bots ziehen lassen: im Takt fragen, solange ein Bot dran ist. Beim Pokern mit Bedenkzeit, nach dem Fold schneller
  const pokerMe = m?.game === 'poker' ? m.state.p?.[me] : null
  const pace = m?.game === 'schocken' ? 800 : !pokerMe ? 900 : pokerMe.dealt && !pokerMe.folded ? 1500 : 800
  const botTimer = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => {
    if (!m?.vs_bot || m.status !== 'playing') return
    let stop = false
    const step = async () => {
      const { data } = await supabase.rpc('match_bot_step', { p_id: id })
      if (stop) return
      if (data === 'acted') load()
      if (data === 'acted' || data === 'wait') botTimer.current = setTimeout(step, pace)
    }
    botTimer.current = setTimeout(step, pace)
    return () => { stop = true; clearTimeout(botTimer.current) }
  }, [m?.vs_bot, m?.status, m?.updated_at, id, load, pace])

  // Ergebnis: Schiffe versenken zeigt erst das Schlachtfeld mit allen Flotten (weiter per Knopf), Schocken den letzten Wurf
  const board = m?.game === 'ships' && m.status === 'finished' && !!m.state.fleets
  const [over, setOver] = useState(false)
  const wasOn = useRef(false)
  useEffect(() => {
    if (m?.status === 'playing') wasOn.current = true
    if (m?.status !== 'finished' && m?.status !== 'aborted') { setOver(false); return }
    if (m.game === 'ships' && m.status === 'finished' && m.state.fleets) return
    const t = setTimeout(() => setOver(true), wasOn.current && m.game === 'schocken' && m.state.phase === 'over' ? 2600 : 0)
    return () => clearTimeout(t)
  }, [m?.id, m?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  // Regeln: beim ersten Spiel automatisch zeigen
  const [rulesOpen, setRulesOpen] = useState(false)
  useEffect(() => {
    if (!m || m.status !== 'playing') return
    const k = `saal-rules-${isSea(m) ? 'seeschlacht' : m.game}`
    try { if (!localStorage.getItem(k)) { localStorage.setItem(k, '1'); setRulesOpen(true) } } catch { /* egal */ }
  }, [m?.game, m?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const leave = async () => {
    setMenu(false)
    await act('match_leave', { p_id: id })
    if (m?.status === 'waiting') nav(m.game === 'poker' ? '/casino/poker' : '/')
    else if (m?.game === 'poker') { if (m.state.p?.[me]?.out) nav('/casino/poker') } // sonst zeigt der Tisch den Rückblick
    else if (players.filter((p) => !p.forfeited).length > 2) { toast('Du hast aufgegeben – die anderen spielen weiter 🏳️'); nav('/') }
  }
  /** Nach dem ✕: gelöscht → raus, sonst weiter wie beim Aufgeben (Ergebnis bzw. Poker-Rückblick) */
  const quitDone = (gone: boolean) => {
    const home = m?.game === 'poker' ? '/casino/poker' : '/'
    if (gone || m?.status === 'waiting' || (m?.game === 'poker' ? m.state.p?.[me]?.out : players.filter((p) => !p.forfeited).length > 2)) { toast('Partie abgebrochen'); nav(home) } else load()
  }
  const rematch = async () => {
    const r = await act<string>('match_rematch', { p_id: id })
    if (r) nav(`/match/${r}`)
  }

  if (err) return <div className="h-dvh grid place-items-center text-center px-8"><div><div className="text-5xl mb-3">🤷</div><div className="font-bold">{err}</div><button onClick={() => nav('/')} className="mt-4 underline">Zur Startseite</button></div></div>
  if (!m || !players.length) return <div className="h-dvh grid place-items-center"><Spinner /></div>

  const info = GAMES[m.game]
  const Game = COMPONENTS[m.game]
  const canQuit = m.status === 'playing' && !players.find((p) => p.user_id === me)?.forfeited && !(m.game === 'poker' && m.state.p?.[me]?.left)
  const top = (
    <TopBar back={m.game === 'poker' ? '/casino/poker' : '/'} title={<span className="text-base">{info.icon} {nameOfGame(m)}{m.pot > 0 && m.game !== 'poker' ? <span className="ml-2 text-xs text-gold">· Pott {fmt(m.pot)}</span> : m.pot > 0 && m.settings.format === 'tour' ? <span className="ml-2 text-xs text-gold">· Preisgeld {fmt(m.pot)}</span> : null}</span>}
      right={<div className="flex gap-1.5">
        {canQuit && <QuitButton onClick={() => setQuit(quitMatch(m, players, me))} />}
        <button type="button" aria-label="Regeln" data-testid="rules" onClick={() => setRulesOpen(true)} className="w-10 h-10 rounded-full glass font-black">?</button>
        <button type="button" aria-label="Menü" data-testid="menu" onClick={() => setMenu(true)} className="w-10 h-10 rounded-full glass font-black">💬</button>
      </div>} />
  )

  return (
    <>
      {m.status === 'waiting' ? (
        <Lobby m={m} players={players} me={me} online={online} onStart={() => act('match_start', { p_id: id })} onLeave={leave} />
      ) : Game ? (
        <Game m={m} players={players} me={me} priv={priv} act={act} rpc={rpc} top={top} lucky={lucky} done={() => setOver(true)} />
      ) : (
        <div className="p-8 text-center">Dieses Spiel kommt bald.</div>
      )}
      {chat.layer}
      {lucky.layer}
      <Sheet open={menu} onClose={() => setMenu(false)} title="Nachricht & Reaktion">
        <ChatPanel onSend={(t) => { chat.sendChat(t); setMenu(false) }} onEmoji={(e) => { chat.sendEmoji(e); setMenu(false) }} />
        {m.status === 'playing' && !(m.game === 'poker' && m.state.p?.[me]?.left) && (
          <button onClick={() => (m.game === 'poker' && !sure ? setSure(true) : leave())} data-testid="forfeit" className={`w-full min-h-12 rounded-2xl border border-loss/50 font-bold mb-2 ${sure ? 'bg-loss text-white' : 'text-loss'}`}>
            {m.game !== 'poker' ? 'Aufgeben 🏳️' : sure ? (m.settings.format === 'cash' ? 'Ja, aufstehen. Was schon im Pott liegt, bleibt drin' : 'Ja, wirklich aufgeben') : m.settings.format === 'cash' ? 'Aufstehen und Chips mitnehmen 👋' : m.state.p?.[me]?.out ? 'Tisch verlassen' : 'Turnier aufgeben 🏳️'}</button>
        )}
      </Sheet>
      <QuitSheet info={quit} onClose={() => setQuit(null)} onDone={quitDone} />
      <RulesSheet open={rulesOpen} onClose={() => setRulesOpen(false)} m={m} />
      <AnimatePresence>
        {over && m.game === 'poker' && m.status === 'finished' ? <PokerResult m={m} players={players} me={me} onRematch={rematch} onHome={() => nav('/casino/poker')} />
          : over && <Result m={m} players={players} me={me} onRematch={rematch} onHome={() => nav('/')} onBoard={board ? () => setOver(false) : undefined} />}
      </AnimatePresence>
    </>
  )
}

const SETTING_LABELS: Record<string, (v: unknown) => string | null> = {
  multi: (v) => (v ? 'Alle schießen gleichzeitig' : null),
  touch: (v) => (v ? 'Schiffe dürfen sich berühren' : 'Schiffe berühren sich nicht'),
  again: (v) => (v ? 'Treffer = nochmal schießen' : null),
  specials: (v) => (v ? 'Modus „Mit Extras“: Aufklärer, Bombe, Torpedo' : 'Modus „Klassisch“: ohne Extras'),
  salvo: (v) => (v ? 'Salve: ein Schuss pro schwimmendem Schiff' : null),
  halves: (v) => (v === 1 ? 'Kurzvariante: eine Halbzeit' : 'Zwei Halbzeiten + Finale'),
  flip6: (v) => (v ? 'Sechsen drehen erlaubt' : null),
  seven: (v) => (v ? '7: Nächster zieht 2' : null),
  stack7: (v) => (v ? '7er stapeln' : null),
  eight: (v) => (v ? '8: Aussetzen' : null),
  jack: (v) => (v ? 'Bube wünscht' : null),
  ace: (v) => (v ? 'Ass: nochmal legen' : null),
  rounds: (v) => (v === 'single' ? 'Eine Runde' : v === 'multi' ? 'Bis 100 Punkte' : `${v} Runden`),
  time: (v) => `${v} Sekunden pro Runde`,
  cats: (v) => `Kategorien: ${(v as string[]).join(', ')}`,
}

export function RulesSheet({ open, onClose, m }: { open: boolean; onClose: () => void; m: Pick<Match, 'game' | 'settings' | 'mode' | 'vs_bot'> }) {
  const info = GAMES[m.game]
  const active = m.game === 'poker' ? describe(m.settings, (m as Match).stake ?? 0) : Object.entries(m.settings ?? {}).map(([k, v]) => SETTING_LABELS[k]?.(v)).filter(Boolean) as string[]
  return (
    <Sheet open={open} onClose={onClose} title={`${info.icon} So geht ${isSea(m) ? 'die Seeschlacht' : info.name}`}>
      <div className="flex flex-col gap-3 pb-2" data-testid="rules-sheet">
        <ol className="flex flex-col gap-2">
          {(isSea(m) ? SEA_RULES : info.rules).map((r, i) => (
            <li key={i} className="flex gap-3 text-sm leading-snug"><span className="w-6 h-6 shrink-0 rounded-full bg-hertha grid place-items-center text-xs font-black">{i + 1}</span><span>{r}</span></li>
          ))}
        </ol>
        {active.length > 0 && (
          <div className="glass rounded-2xl p-3">
            <div className="text-xs font-black text-muted mb-1.5">IN DIESER PARTIE</div>
            <div className="flex flex-wrap gap-1.5">{active.map((a) => <span key={a} className="text-xs font-bold rounded-full bg-white/10 px-2.5 py-1">{a}</span>)}</div>
          </div>
        )}
        {m.game === 'poker' && <RankingList />}
        <motion.button whileTap={{ scale: 0.97 }} onClick={onClose} className="h-12 rounded-2xl btn-primary font-black">Alles klar</motion.button>
      </div>
    </Sheet>
  )
}

function Lobby({ m, players, me, online, onStart, onLeave }: { m: Match; players: MatchPlayer[]; me: string; online: Set<string>; onStart: () => void; onLeave: () => void }) {
  const toast = useToast()
  const info = GAMES[m.game]
  const url = `${location.origin}${location.pathname}#/join/${m.code}`
  const text = `${info.icon} ${nameOfGame(m)}! Komm rein: ${url}${m.game === 'poker' ? ` (Code ${m.code})` : ''}`
  const host = m.created_by === me
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: info.name, text }); else { await navigator.clipboard.writeText(text); toast('Link kopiert 📋', 'good') } } catch { /* abgebrochen */ }
  }
  return (
    <div className="min-h-dvh max-w-md mx-auto flex flex-col">
      <TopBar back={m.game === 'poker' ? '/casino/poker' : '/'} title={`${nameOfGame(m)} · ${players.length}/${m.max_players}`} />
      <div className="flex-1 flex flex-col items-center px-6 gap-4 text-center pb-safe">
        <div className="text-6xl mt-2">{info.icon}</div>
        {m.game === 'poker' && (
          <div>
            <div className="text-sm text-muted font-semibold">Code für die Poker-Lobby</div>
            <div className="font-mono font-black text-5xl tracking-[.15em] text-glow" data-testid="game-code">{m.code}</div>
          </div>
        )}
        {m.stake > 0 && <div className="flex items-center gap-1 text-sm font-bold text-gold"><CoinIcon size={16} /> Einsatz {fmt(m.stake)} pro Spieler · Pott {fmt(m.pot)}</div>}
        {m.game === 'poker' && <div className="text-xs text-muted leading-snug">{describe(m.settings, m.stake).join(' · ')}</div>}
        <div className="w-full glass rounded-2xl p-3 flex flex-col gap-1.5" data-testid="lobby">
          {Array.from({ length: m.max_players }, (_, i) => players[i]).map((p, i) => (
            <div key={i} className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${p ? 'bg-white/8' : 'border border-dashed border-white/15'}`}>
              <span className={`relative w-9 h-9 rounded-full grid place-items-center text-sm font-black ${p ? 'bg-hertha' : 'bg-white/5 text-muted'}`}>
                {p ? <Portrait id={p.user_id} name={p.profiles?.display_name} /> : i + 1}
                {p && online.has(p.user_id) && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-win border border-night" />}
              </span>
              <span className={`flex-1 text-left text-sm font-bold ${p ? '' : 'text-muted font-normal'}`}>
                {p ? `${p.profiles?.display_name}${p.user_id === m.created_by ? ' 👑' : ''}${p.user_id === me ? ' (du)' : ''}` : 'frei …'}
              </span>
            </div>
          ))}
        </div>
        <p className="text-muted text-sm">{host ? 'Schick den Link rum. Bei vollem Tisch geht’s automatisch los – oder du startest früher.' : 'Warte, bis der Gastgeber startet …'}</p>
        <div className="w-full flex flex-col gap-2">
          {host && m.max_players > 2 && (
            <motion.button whileTap={{ scale: 0.97 }} disabled={players.length < 2} onClick={onStart} data-testid="start-game" className="h-14 rounded-2xl btn-gold font-black text-lg disabled:opacity-40">
              {players.length < 2 ? 'Warte auf Mitspieler …' : `Jetzt starten (${players.length} Spieler)`}
            </motion.button>
          )}
          <motion.button whileTap={{ scale: 0.97 }} onClick={share} data-testid="share-link" data-code={m.code} className="h-14 rounded-2xl btn-white font-black text-lg">Link teilen</motion.button>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="h-14 rounded-2xl bg-[#25d366] text-[#053d1c] font-black text-lg grid place-items-center">Per WhatsApp schicken</a>
          <button onClick={onLeave} className="h-12 text-muted font-semibold">{host ? 'Abbrechen' : 'Verlassen'}</button>
        </div>
      </div>
    </div>
  )
}

function Result({ m, players, me, onRematch, onHome, onBoard }: { m: Match; players: MatchPlayer[]; me: string; onRematch: () => void; onHome: () => void; onBoard?: () => void }) {
  const [rounds, setRounds] = useState(false)
  const won = !!m.winners?.includes(me)
  const mine = players.find((p) => p.user_id === me)
  const sea = isSea(m), fell = (p: MatchPlayer) => (sea && !p.forfeited ? Number(m.state.out?.[p.user_id] ?? 999) : -1)
  const sorted = [...players].sort((a, b) => Number(!!m.winners?.includes(b.user_id)) - Number(!!m.winners?.includes(a.user_id)) || fell(b) - fell(a) || b.score - a.score)
  return (<>
    {m.game === 'slf' && <SlfRounds open={rounds} onClose={() => setRounds(false)} m={m} players={players} me={me} />}
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="fixed inset-0 z-50 bg-night/92 grid place-items-center px-6 overflow-y-auto">
      <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', damping: 15 }} className="w-full max-w-sm glass rounded-[28px] p-6 my-6 text-center">
        <div className={`text-4xl font-black italic ${won ? 'text-gold' : ''}`} data-testid="result-title">
          {m.status === 'aborted' ? 'Abgebrochen' : won ? ((m.winners?.length ?? 0) > 1 && sea ? 'GETEILTER SIEG! 🏆' : 'SIEG! 🏆') : m.winners?.length ? 'Verloren 😤' : 'Unentschieden'}
        </div>
        <div className="flex flex-col gap-2 mt-5">
          {sorted.map((p) => (
            <div key={p.user_id} className={`rounded-2xl p-3 flex items-center gap-3 ${m.winners?.includes(p.user_id) ? 'bg-gold/15 border border-gold/40' : 'bg-white/5'}`}>
              <span className="text-xl">{p.forfeited ? '🏳️' : m.winners?.includes(p.user_id) ? '👑' : '🎲'}</span>
              <FaceDot id={p.user_id} name={p.profiles?.display_name} className="w-9 h-9" />
              <span className="flex-1 text-left font-bold">{p.user_id === me ? 'Du' : p.profiles?.display_name}</span>
              {sea && <span className="text-right leading-tight"><span className="block font-mono font-black">{p.score} Treffer</span><span className="block text-xs text-muted">{p.forfeited ? 'aufgegeben' : m.winners?.includes(p.user_id) && m.state.out?.[p.user_id] === undefined ? 'schwimmt noch' : `Runde ${m.state.out?.[p.user_id]} versenkt`}</span></span>}
              {m.game !== 'ships' && m.game !== 'schocken' && <span className="font-mono text-xl font-black">{p.score}</span>}
              {m.game === 'schocken' && m.state.loser === p.user_id && <span className="text-xs font-black text-loss">zahlt die Runde 🍺</span>}
            </div>
          ))}
        </div>
        {mine?.reward && <RewardCard r={mine.reward} parts={[{ k: m.winners?.includes(me) ? 'win' : 'play', n: mine.reward.coins }]} />}
        {mine?.reward?.note && <div className="text-xs text-muted mt-2">Keine Siegprämie: {mine.reward.note}</div>}
        <div className="flex flex-col gap-2 mt-6">
          {m.status === 'finished' && <motion.button whileTap={{ scale: 0.97 }} onClick={onRematch} data-testid="rematch" className="h-14 rounded-2xl btn-primary font-black text-lg">{m.rematch_id ? 'Zur Revanche ➜' : 'Revanche 🔁'}</motion.button>}
          {m.game === 'slf' && !!m.state.history?.length && <button onClick={() => setRounds(true)} data-testid="slf-rounds-open" className="h-12 rounded-2xl bg-white/10 font-bold">Alle Runden ansehen 📊</button>}
          {onBoard && <button onClick={onBoard} data-testid="ships-board" className="h-12 rounded-2xl bg-white/10 font-bold">Flotten nochmal ansehen 👀</button>}
          {m.status === 'finished' && <ShareResult src="match" id={m.id} />}
          <button onClick={onHome} className="h-12 rounded-2xl bg-white/10 font-bold">Startseite</button>
        </div>
      </motion.div>
    </motion.div>
  </>)
}

export { errText }
