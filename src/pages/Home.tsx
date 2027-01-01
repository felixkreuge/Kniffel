import { onLive, soon } from '../lib/live'
import { useSecret } from '../lib/secret'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../lib/auth'
import { errText, supabase } from '../lib/supabase'
import { Logo, Page, useToast } from '../components/ui'
import { kit } from '../lib/scoring'
import type { Game, Profile } from '../lib/types'
import { fx } from '../lib/fx'
import { CoinPill } from '../components/Coins'
import { levelProgress, fmt } from '../lib/levels'
import { berlinToday } from './casino/DailyWheel'
import { NewMatchSheet } from './match/NewMatch'
import { GamePicker, GameTiles, NewKniffelSheet, SaalKind, TileKind, isKniffelKind } from './match/NewKniffel'
import { GAMES, Match } from './match/types'
import { Mate, useFriends } from '../lib/friends'
import { FriendsBar, FriendsSheet } from '../components/Friends'
import { useZettel } from '../lib/zettelStore'
import { ZettelCard } from './zettel/ZettelPage'
import type { ZettelStart } from './zettel/Setup'
import { PushCard } from '../components/PushSettings'
import { GameRowCard, QuitInfo, QuitSheet, quitGame, quitMatch } from '../components/Quit'

type MatchRow = Match & { match_players: { user_id: string; forfeited: boolean; is_bot: boolean; profiles: { display_name: string } }[] }
/** Allein gegen Bots: da wartet niemand auf mich */
const soloBot = (m: MatchRow) => !!m.vs_bot && m.match_players.filter((p) => !p.is_bot).length < 2

type GameRow = Game & { game_players: { user_id: string; total: number; forfeited: boolean; scores: Record<string, number>; profiles: Pick<Profile, 'display_name'> }[] }

const NEWS_KEY = 'news-saal16'
export function Home() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const [news, setNews] = useState(() => { try { return !localStorage.getItem(NEWS_KEY) } catch { return false } })
  const closeNews = () => { setNews(false); try { localStorage.setItem(NEWS_KEY, '1') } catch { /* egal */ } }
  const toast = useToast()
  const secret = useSecret()
  const closeNew = useCallback(() => setNewGame(null), [])
  const [games, setGames] = useState<GameRow[]>([])
  const [matches, setMatches] = useState<MatchRow[]>([])
  const [newGame, setNewGame] = useState<{ kind: SaalKind; friend?: Mate } | null>(null)
  const [disabled, setDisabled] = useState<Set<string>>(new Set())
  const [pick, setPick] = useState<Mate | null>(null)
  const [all, setAll] = useState(false)
  const [quit, setQuit] = useState<QuitInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const me = profile!.id
  const friends = useFriends(me)
  const zettel = useZettel(me)
  const [params, setParams] = useSearchParams()
  const [mates, setMates] = useState(false)
  const closeMates = useCallback(() => setMates(false), [])
  const challenge = (friend: Mate) => { setMates(false); setPick(friend) }
  // aus einer Push-Nachricht (Kumpel-Anfrage)
  useEffect(() => { if (params.has('kumpels')) { setMates(true); setParams({}, { replace: true }) } }, [params, setParams])
  /** Spiel gewählt: Zettel hat eine eigene Seite, alles andere ein Fenster */
  const choose = (kind: TileKind, friend?: Mate) => {
    if (kind === 'zettel') nav('/zettel/neu', { state: { seats: friend ? [friend] : [] } satisfies ZettelStart })
    else if (kind === 'poker') nav('/casino/poker', { state: { who: 'friends', friend } })
    else setNewGame({ kind, friend })
  }
  const load = useCallback(async () => {
    const [{ data }, { data: ms }] = await Promise.all([
      supabase.from('games').select('*, game_players(user_id, total, forfeited, scores, profiles(display_name))')
        .in('status', ['waiting', 'playing']).order('updated_at', { ascending: false }).limit(50),
      supabase.from('matches').select('*, match_players(user_id, forfeited, is_bot, profiles(display_name))')
        .in('status', ['waiting', 'playing']).order('updated_at', { ascending: false }).limit(50),
    ])
    if (data) setGames(data as GameRow[])
    if (ms) setMatches(ms as MatchRow[])
  }, [])

  useEffect(() => {
    supabase.from('match_games').select('id, enabled').then(({ data }) => {
      if (data) setDisabled(new Set((data as { id: string; enabled: boolean }[]).filter((g) => !g.enabled).map((g) => g.id)))
    })
  }, [])

  useEffect(() => {
    load()
    const again = soon(load)
    return onLive(async (e) => {
      if (e && !['games', 'matches', 'game_players'].includes(e.table)) return
      again()
      if (e?.table !== 'game_players' || e.op !== 'INSERT' || e.row.user_id !== me) return
      const { data } = await supabase.from('games').select('created_by, mode, profiles!games_created_by_fkey(display_name)').eq('id', e.row.game_id as string).maybeSingle()
      const d = data as { created_by: string; mode: string; profiles: { display_name: string } } | null
      if (d && d.created_by !== me) { fx.turn(); toast(d.mode === 'paper' ? `📝 ${d.profiles.display_name} hat euren Zettel geschickt` : `⚔️ ${d.profiles.display_name} fordert dich heraus!`, 'good') }
    })
  }, [me, load, toast])

  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try { await fn() } catch (e) { toast(errText(e), 'error') } finally { setBusy(false) }
  }
  const filled = (g: GameRow, uid: string) => Object.keys(g.game_players.find((p) => p.user_id === uid)?.scores ?? {}).length
  const answer = (g: GameRow, ok: boolean) => run(async () => {
    const { error } = await supabase.rpc('paper_answer', { p_game: g.id, p_ok: ok })
    if (error) throw error
    toast(ok ? 'Zettel zählt ✓' : 'Zettel verworfen', ok ? 'good' : 'info')
    load()
  })
  const papers = games.filter((g) => g.mode === 'paper')
  const running = games.filter((g) => g.mode !== 'paper' && !g.game_players.some((p) => p.user_id === me && p.forfeited)) // aufgegeben = weg aus der Liste
  const fields = (g: GameRow) => kit(g.rules).cats.length
  const isMyTurn = (g: GameRow) => g.status === 'playing' && (g.mode === 'async' ? filled(g, me) < fields(g) : g.current_player === me)

  const gameCard = (g: GameRow) => {
    const opp = g.game_players.find((p) => p.user_id !== me)
    const n = g.game_players.length
    const mine = g.game_players.find((p) => p.user_id === me)
    const turn = isMyTurn(g)
    return (
      <GameRowCard key={g.id} id={g.id} turn={turn} onOpen={() => nav(`/game/${g.id}`)} onQuit={() => setQuit(quitGame(g, g.game_players, me))}>
        <div className="w-11 h-11 rounded-xl bg-hertha/40 grid place-items-center text-xl">
          {g.mode === 'solo' ? '🎯' : g.status === 'waiting' ? '⏳' : g.mode === 'async' ? '🕐' : '⚔️'}
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-bold truncate">
            {g.rules?.variant === 'six' && <span className="text-gold">6er · </span>}
            {g.mode === 'solo' ? 'Solo-Training' : g.status === 'waiting' ? `Wartet auf ${g.max_players > 2 ? 'Mitspieler' : 'Kumpel'}` : `${g.mode === 'async' ? 'Unabhängig' : 'Live'} ${n > 2 ? `· ${n}er-Runde` : `vs ${opp?.profiles.display_name ?? '?'}`}`}
          </div>
          <div className="text-xs text-muted">
            {g.mode === 'async' && opp
              ? (n > 2 ? `Du ${filled(g, me)}/${fields(g)} · ${g.game_players.filter((p) => p.user_id !== me && filled(g, p.user_id) === fields(g)).length}/${n - 1} Gegner fertig` : `Du ${filled(g, me)}/${fields(g)} · ${opp.profiles.display_name} ${filled(g, opp.user_id)}/${fields(g)} · Punkte verdeckt`)
              : n > 2 ? `Runde ${Math.min(g.round, fields(g))}/${fields(g)} · ${g.game_players.map((p) => p.profiles.display_name).join(', ')}`
              : `Runde ${Math.min(g.round, fields(g))}/${fields(g)}${secret && opp ? ' · Punkte geheim' : ` · ${mine?.total ?? 0}${opp ? ` : ${opp.total}` : ''} Punkte`}`}
          </div>
        </div>
        <div className={`shrink-0 max-w-14 text-center leading-tight text-xs font-black ${turn ? 'text-cyan' : 'text-muted'}`}>{turn ? 'DU BIST DRAN' : g.status === 'waiting' ? '' : 'wartet'}</div>
      </GameRowCard>
    )
  }
  const matchCard = (mt: MatchRow) => {
    const turn = GAMES[mt.game].homeTurn(mt, me)
    const others = mt.match_players.filter((p) => p.user_id !== me).map((p) => p.profiles.display_name)
    return (
      <GameRowCard key={mt.id} id={mt.id} turn={turn} onOpen={() => nav(`/match/${mt.id}`)} onQuit={() => setQuit(quitMatch(mt, mt.match_players, me))}>
        <div className={`w-11 h-11 rounded-xl grid place-items-center text-xl bg-gradient-to-br ${GAMES[mt.game].grad}`}>{GAMES[mt.game].icon}</div>
        <div className="flex-1 min-w-0">
          <div className="font-bold truncate">{GAMES[mt.game].name}{others.length ? ` vs ${others.join(', ')}` : ''}</div>
          <div className="text-xs text-muted">{mt.status === 'waiting' ? 'Warteraum' : soloBot(mt) ? 'Gegen Bot 🤖' : mt.mode === 'async' ? 'Nebenbei' : 'Live'}{mt.pot ? ` · Pott ${mt.pot}` : ''}</div>
        </div>
        <div className={`shrink-0 max-w-14 text-center leading-tight text-xs font-black ${turn ? 'text-cyan' : 'text-muted'}`}>{turn ? 'DU BIST DRAN' : ''}</div>
      </GameRowCard>
    )
  }
  // Alles Laufende in einer Liste: erst wo ein Kumpel auf mich wartet, dann Solo/Bot, dann der Rest
  const list = [
    ...running.map((g) => ({ at: g.updated_at, rank: !isMyTurn(g) ? 2 : g.mode === 'solo' ? 1 : 0, id: g.id, card: () => gameCard(g) })),
    ...matches.filter((mt) => GAMES[mt.game] && !mt.match_players.some((p) => p.user_id === me && p.forfeited) && !(mt.game === 'poker' && (mt.state.p?.[me]?.left || mt.state.p?.[me]?.out))).map((mt) => ({ at: mt.updated_at, rank: !GAMES[mt.game].homeTurn(mt, me) ? 2 : soloBot(mt) ? 1 : 0, id: mt.id, card: () => matchCard(mt) })),
  ].sort((x, y) => x.rank - y.rank || (x.at < y.at ? 1 : -1))
  const myTurn = list.filter((x) => x.rank === 0).length
  const shown = all ? list : list.slice(0, Math.max(3, myTurn))

  return (
    <Page>
      <div className="pt-safe px-5 flex items-center justify-between">
        <Logo size="sm" />
        <button onClick={() => nav('/casino')} aria-label="Coins"><CoinPill value={profile!.coins} /></button>
      </div>
      <LevelCard />

      <div className="px-4 mt-3 flex flex-col gap-3">
        {/* Zettel vom Tisch: bestätigen */}
        {papers.map((g) => {
          const mineToConfirm = g.created_by !== me
          return (
            <div key={g.id} className={`glass rounded-2xl p-3 ${mineToConfirm ? 'ring-2 ring-gold' : ''}`} data-testid="paper-card">
              <div className="font-black">📝 {mineToConfirm ? 'Stimmt der Zettel?' : 'Zettel wartet auf Bestätigung'}</div>
              <div className="text-sm text-muted mb-2">
                {[...g.game_players.map((p) => ({ name: p.user_id === me ? 'Du' : p.profiles.display_name, total: p.total })), ...(g.guests ?? [])]
                  .sort((a, b) => b.total - a.total).map((p) => `${p.name} ${p.total}`).join(' · ')}
              </div>
              <div className="flex gap-2">
                {mineToConfirm && <button disabled={busy} onClick={() => answer(g, true)} data-testid="paper-yes" className="flex-1 h-12 rounded-xl btn-primary font-black">Passt, zählt ✓</button>}
                <button disabled={busy} onClick={() => answer(g, false)} data-testid="paper-no" className="flex-1 h-12 rounded-xl bg-white/10 font-bold">{mineToConfirm ? 'Stimmt nicht' : 'Zurückziehen'}</button>
              </div>
            </div>
          )
        })}

        {/* Laufende Spiele: ganz oben */}
        {list.length > 0 && (
          <div data-testid="running">
            <div className="flex items-center justify-between px-1 mb-2">
              <div className="font-black text-lg">Laufende Spiele</div>
              {myTurn > 0 && <span className="text-xs font-black bg-cyan text-night rounded-full px-2 py-0.5" data-testid="my-turns">{myTurn}× du bist dran</span>}
            </div>
            <div className="flex flex-col gap-2" data-testid="matches-list">{shown.map((x) => x.card())}</div>
            {list.length > Math.max(3, myTurn) && (
              <button type="button" onClick={() => setAll(!all)} data-testid="running-all" className="w-full h-12 font-bold text-sm text-muted">{all ? 'Weniger zeigen' : `Alle ${list.length} zeigen`}</button>
            )}
          </div>
        )}
        {zettel.list.length > 0 && (
          <div data-testid="open-zettel">
            <div className="font-black text-lg px-1 mb-2">📝 Offene Zettel</div>
            <div className="flex flex-col gap-2">
              {zettel.list.slice(0, 3).map((z) => <ZettelCard key={z.id} z={z} me={me} onClick={() => nav(`/zettel/${z.id}`)} />)}
              {zettel.list.length > 3 && <button type="button" onClick={() => nav('/zettel')} className="h-12 font-bold text-sm text-muted">Alle {zettel.list.length} zeigen</button>}
            </div>
          </div>
        )}
        <QuitSheet info={quit} onClose={() => setQuit(null)} onDone={() => { toast('Partie abgebrochen'); load() }} />
        <PushCard />

        {/* Spielesaal */}
        <div>
          <div className="font-black text-lg px-1 mb-2">🎮 Spielesaal</div>
          {news && (
            <div className="glass rounded-2xl p-3 mb-2 flex gap-3 items-start bg-gold/10" data-testid="whats-new">
              <span className="text-2xl">✨</span>
              <div className="flex-1 text-sm">
                <div className="font-black">Was ist neu</div>
                <div className="text-muted text-xs leading-snug">♠️ Poker im Casino: Texas Hold’em bis 6 Leute, auch gegen Bots · 🎡 Glücksräder und Roulette: jetzt mit dem Finger drehen · ✏️ Neuer Name? Kannst du jetzt im Profil ändern · ✕ Partien abbrechen: direkt in der Liste oder im Spiel, auch Poker · 🧹 Offene Spiele, die eine Woche liegen, werden gelöscht</div>
              </div>
              <button onClick={closeNews} className="w-12 h-12 -m-2 grid place-items-center text-muted" data-testid="whats-new-close" aria-label="Schließen">✕</button>
            </div>
          )}
          <GameTiles disabled={disabled} onPick={(kind) => choose(kind)} prefix="saal" />
        </div>
        <GamePicker friend={pick} disabled={disabled} onClose={() => setPick(null)} onPick={(kind) => { choose(kind, pick ?? undefined); setPick(null) }} />
        <NewKniffelSheet kind={newGame && isKniffelKind(newGame.kind) ? newGame.kind : null} friend={newGame?.friend} onClose={closeNew} />
        <NewMatchSheet game={newGame && !isKniffelKind(newGame.kind) && newGame.kind !== 'poker' ? newGame.kind : null} friend={newGame?.friend} onClose={closeNew} />

        {/* Kumpels: ganz unten */}
        {friends.rows && <FriendsBar rows={friends.rows} onOpen={() => setMates(true)} onPick={challenge} />}
        <FriendsSheet open={mates} me={me} rows={friends.rows ?? []} reload={friends.reload} onClose={closeMates} onPick={challenge} />
      </div>
    </Page>
  )
}

function LevelCard() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const lp = levelProgress(profile!.xp)
  const daily = profile!.last_daily !== berlinToday()
  return (
    <div className="px-4 mt-4 flex gap-2">
      <div className="flex-1 glass rounded-2xl px-3 py-2 flex items-center gap-3" data-testid="level-card">
        <div className="relative w-11 h-11 shrink-0">
          <svg viewBox="0 0 44 44" className="w-11 h-11 -rotate-90">
            <circle cx="22" cy="22" r="19" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="4" />
            <motion.circle cx="22" cy="22" r="19" fill="none" stroke="#3fd0ff" strokeWidth="4" strokeLinecap="round"
              strokeDasharray={2 * Math.PI * 19} initial={{ strokeDashoffset: 2 * Math.PI * 19 }} animate={{ strokeDashoffset: 2 * Math.PI * 19 * (1 - lp.pct) }} />
          </svg>
          <span className="absolute inset-0 grid place-items-center font-black text-lg" data-testid="level">{lp.level}</span>
        </div>
        <div className="min-w-0">
          <div className="font-black leading-tight truncate">Na, {profile!.display_name}!</div>
          <div className="text-[11px] text-muted font-semibold">Level {lp.level} · {fmt(lp.into)}/{fmt(lp.need)} XP</div>
        </div>
      </div>
      {daily && (
        <motion.button whileTap={{ scale: 0.93 }} onClick={() => nav('/casino')} animate={{ rotate: [0, 6, -6, 0] }} transition={{ repeat: Infinity, duration: 1.8 }}
          className="w-16 rounded-2xl bg-gradient-to-br from-gold to-[#ff8a00] text-night font-black text-[10px] flex flex-col items-center justify-center leading-tight">
          <span className="text-2xl">🎡</span>Gratis
        </motion.button>
      )}
    </div>
  )
}
