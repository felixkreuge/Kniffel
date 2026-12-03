import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../lib/auth'
import { errText, supabase } from '../lib/supabase'
import { Logo, Page, Sheet, Toggle, useToast } from '../components/ui'
import { DEFAULT_RULES, Rules } from '../lib/scoring'
import type { Game, Profile } from '../lib/types'
import { Cup } from '../components/Cup'
import { fx } from '../lib/fx'
import { CoinPill } from '../components/Coins'
import { levelProgress, fmt } from '../lib/levels'
import { berlinToday } from './casino/DailyWheel'
import { NewMatchSheet } from './match/NewMatch'
import { GAMES, GameKind, Match, isNewGame } from './match/types'

type MatchRow = Match & { match_players: { user_id: string; forfeited: boolean; profiles: { display_name: string } }[] }

type GameRow = Game & { game_players: { user_id: string; total: number; scores: Record<string, number>; profiles: Pick<Profile, 'display_name'> }[] }

const RULES_KEY = 'kniffel-rules'
function loadRules(): Rules {
  try { return { ...DEFAULT_RULES, ...JSON.parse(localStorage.getItem(RULES_KEY) ?? '{}') } } catch { return DEFAULT_RULES }
}

const NEWS_KEY = 'news-saal2'
export function Home() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const [news, setNews] = useState(() => { try { return !localStorage.getItem(NEWS_KEY) } catch { return false } })
  const closeNews = () => { setNews(false); try { localStorage.setItem(NEWS_KEY, '1') } catch { /* egal */ } }
  const toast = useToast()
  const [games, setGames] = useState<GameRow[]>([])
  const [matches, setMatches] = useState<MatchRow[]>([])
  const [newGame, setNewGame] = useState<GameKind | null>(null)
  const [disabled, setDisabled] = useState<Set<string>>(new Set())
  const [rules, setRules] = useState<Rules>(loadRules)
  const [maxPlayers, setMaxPlayers] = useState(2)
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([])
  const [duelMode, setDuelMode] = useState<'duel' | 'async'>(() => { try { return localStorage.getItem('kniffel-duelmode') === 'async' ? 'async' : 'duel' } catch { return 'duel' } })
  useEffect(() => { try { localStorage.setItem('kniffel-duelmode', duelMode) } catch { /* egal */ } }, [duelMode])
  const [sheet, setSheet] = useState<null | 'duel' | 'challenge'>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Profile[]>([])
  const [recent, setRecent] = useState<{ id: string; name: string }[]>([])

  const me = profile!.id
  const load = useCallback(async () => {
    const { data } = await supabase
      .from('games')
      .select('*, game_players(user_id, total, scores, profiles(display_name))')
      .in('status', ['waiting', 'playing'])
      .order('updated_at', { ascending: false })
      .limit(20)
    setGames((data as GameRow[]) ?? [])
    const { data: ms } = await supabase.from('matches').select('*, match_players(user_id, forfeited, profiles(display_name))')
      .in('status', ['waiting', 'playing']).order('updated_at', { ascending: false }).limit(20)
    setMatches((ms as MatchRow[]) ?? [])
  }, [])

  useEffect(() => {
    supabase.from('match_games').select('id, enabled').then(({ data }) => {
      if (data) setDisabled(new Set((data as { id: string; enabled: boolean }[]).filter((g) => !g.enabled).map((g) => g.id)))
    })
  }, [])

  useEffect(() => {
    load()
    supabase.rpc('player_stats').then(({ data }) => {
      if (data?.opponents) setRecent((data.opponents as { id: string; name: string }[]).slice(0, 6))
    })
    const ch = supabase
      .channel(`home-${me}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'games' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, () => load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'game_players', filter: `user_id=eq.${me}` }, async (p) => {
        const gid = (p.new as { game_id: string }).game_id
        const { data } = await supabase.from('games').select('created_by, profiles!games_created_by_fkey(display_name)').eq('id', gid).maybeSingle()
        const d = data as { created_by: string; profiles: { display_name: string } } | null
        if (d && d.created_by !== me) { fx.turn(); toast(`⚔️ ${d.profiles.display_name} fordert dich heraus!`, 'good') }
        load()
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [me, load, toast])

  useEffect(() => { try { localStorage.setItem(RULES_KEY, JSON.stringify(rules)) } catch { /* egal */ } }, [rules])

  useEffect(() => {
    if (sheet !== 'challenge' || q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('profiles').select('*').ilike('username', `%${q.trim().toLowerCase()}%`).eq('is_bot', false).neq('id', me).limit(8)
      setFound((data as Profile[]) ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [q, sheet, me])

  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try { await fn() } catch (e) { toast(errText(e), 'error') } finally { setBusy(false) }
  }
  const create = (mode: 'duel' | 'solo' | 'async', opponent?: string) => run(async () => {
    const { data, error } = await supabase.rpc('create_game', { p_mode: mode, p_rules: rules, p_opponent: opponent ?? null })
    if (error) throw error
    nav(`/game/${data}`)
  })
  const createGroup = (mode: 'duel' | 'async', opponents: string[], max = 6) => run(async () => {
    const { data, error } = await supabase.rpc('create_group_game', { p_mode: mode, p_rules: rules, p_opponents: opponents.length ? opponents : null, p_max: max })
    if (error) throw error
    setPicked([])
    nav(`/game/${data}`)
  })
  const togglePick = (f: { id: string; name: string }) => setPicked((ps) =>
    ps.some((p) => p.id === f.id) ? ps.filter((p) => p.id !== f.id) : ps.length >= 5 ? ps : [...ps, f])
  const join = () => run(async () => {
    const { data, error } = await supabase.rpc('join_any', { p_code: code })
    if (error) throw error
    nav(data.kind === 'match' ? `/match/${data.id}` : `/game/${data.id}`)
  })

  const filled = (g: GameRow, uid: string) => Object.keys(g.game_players.find((p) => p.user_id === uid)?.scores ?? {}).length
  const isMyTurn = (g: GameRow) => g.status === 'playing' && (g.mode === 'async' ? filled(g, me) < 13 : g.current_player === me)
  const myTurn = games.filter(isMyTurn).length + matches.filter((mt) => GAMES[mt.game]?.homeTurn(mt, me)).length

  return (
    <Page>
      <div className="pt-safe px-5 flex items-center justify-between">
        <Logo size="sm" />
        <button onClick={() => nav('/casino')} aria-label="Coins"><CoinPill value={profile!.coins} /></button>
      </div>
      <LevelCard />

      <div className="px-4 mt-3 flex flex-col gap-3">
        {/* Hero */}
        <motion.div
          initial={{ scale: 0.96, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="relative overflow-hidden rounded-[28px] p-5 bg-gradient-to-br from-hertha-light via-hertha to-navy shadow-[0_20px_60px_-20px_rgba(43,140,255,.8)]"
        >
          <div className="absolute inset-0 opacity-15" style={{ background: 'repeating-linear-gradient(115deg,#fff 0 18px,transparent 18px 44px)' }} />
          <div className="absolute -right-4 -bottom-6 rotate-12 opacity-90"><Cup id={profile!.cup} size={110} /></div>
          <div className="relative">
            <div className="text-[11px] font-black tracking-[.25em] text-white/80">LIVE · 1 GEGEN 1</div>
            <div className="text-[34px] font-black italic leading-[1.05] mt-1">Zock gegen<br />deinen Kumpel.</div>
            <div className="flex gap-2 mt-4 max-w-[230px]">
              <motion.button whileTap={{ scale: 0.95 }} onClick={() => setSheet('challenge')} className="flex-1 h-12 rounded-2xl btn-white font-black" data-testid="challenge-btn">
                Herausfordern
              </motion.button>
              <motion.button whileTap={{ scale: 0.95 }} onClick={() => setSheet('duel')} className="h-12 px-4 rounded-2xl bg-white/15 border border-white/30 font-black" data-testid="code-btn">
                Code
              </motion.button>
            </div>
          </div>
        </motion.div>

        {/* Code eingeben */}
        <form onSubmit={(e) => { e.preventDefault(); join() }} className="glass rounded-2xl p-2 flex gap-2">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))}
            placeholder="CODE"
            aria-label="Spielcode"
            data-testid="code-input"
            autoCapitalize="characters"
            className="flex-1 min-w-0 h-12 bg-transparent px-3 text-2xl font-mono font-black tracking-[.4em] outline-none placeholder:text-white/20"
          />
          <button disabled={code.length !== 4 || busy} className="h-12 px-5 rounded-xl btn-primary font-black disabled:opacity-40" data-testid="join-btn">
            Beitreten
          </button>
        </form>

        {/* Spielesaal */}
        <div>
          <div className="font-black text-lg px-1 mb-2">🎮 Spielesaal</div>
          {news && (
            <div className="glass rounded-2xl p-3 mb-2 flex gap-3 items-start bg-gold/10" data-testid="whats-new">
              <span className="text-2xl">✨</span>
              <div className="flex-1 text-sm">
                <div className="font-black">Was ist neu im Saal</div>
                <div className="text-muted text-xs leading-snug">🤖 Gegen Bots üben · 📱 Pass & Play an einem Handy · 📊 Statistik pro Spiel · 🛍️ Kartenrücken, Flotten, Bierdeckel & Kacheln im Shop</div>
              </div>
              <button onClick={closeNews} className="w-12 h-12 -m-2 grid place-items-center text-muted" data-testid="whats-new-close" aria-label="Schließen">✕</button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(GAMES) as GameKind[]).filter((k) => !disabled.has(k)).map((k) => (
              <motion.button key={k} whileTap={{ scale: 0.95 }} onClick={() => setNewGame(k)} data-testid={`saal-${k}`}
                className={`relative overflow-hidden rounded-2xl p-3 h-24 text-left bg-gradient-to-br ${GAMES[k].grad} shadow-lg`}>
                <div className="absolute right-2 top-1 text-4xl">{GAMES[k].icon}</div>
                {isNewGame(GAMES[k]) && <span className="absolute left-2 top-2 text-[10px] font-black rounded-full bg-gold text-night px-1.5 py-0.5" data-testid={`new-${k}`}>NEU</span>}
                <div className="absolute bottom-2 left-3 right-2">
                  <div className="font-black leading-tight">{GAMES[k].name}</div>
                  <div className="text-[10px] text-white/75 leading-tight">{GAMES[k].min === GAMES[k].max ? `${GAMES[k].min} Spieler` : `${GAMES[k].min}–${GAMES[k].max} Spieler`}</div>
                </div>
              </motion.button>
            ))}
          </div>
        </div>
        <NewMatchSheet game={newGame} onClose={() => setNewGame(null)} />

        {/* Laufende Saal-Spiele */}
        {matches.length > 0 && (
          <div className="flex flex-col gap-2" data-testid="matches-list">
            {matches.map((mt) => {
              if (!GAMES[mt.game]) return null
              const turn = GAMES[mt.game].homeTurn(mt, me)
              const others = mt.match_players.filter((p) => p.user_id !== me).map((p) => p.profiles.display_name)
              return (
                <motion.button key={mt.id} whileTap={{ scale: 0.98 }} onClick={() => nav(`/match/${mt.id}`)}
                  className={`glass rounded-2xl p-3 flex items-center gap-3 text-left ${turn ? 'ring-2 ring-cyan' : ''}`}>
                  <div className={`w-11 h-11 rounded-xl grid place-items-center text-xl bg-gradient-to-br ${GAMES[mt.game].grad}`}>{GAMES[mt.game].icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold truncate">{GAMES[mt.game].name}{others.length ? ` vs ${others.join(', ')}` : ''}</div>
                    <div className="text-xs text-muted">{mt.status === 'waiting' ? `Warteraum · Code ${mt.code}` : mt.vs_bot ? 'Gegen Bot 🤖' : mt.mode === 'async' ? 'Nebenbei' : 'Live'}{mt.pot ? ` · Pott ${mt.pot}` : ''}</div>
                  </div>
                  <div className={`text-xs font-black ${turn ? 'text-cyan' : 'text-muted'}`}>{turn ? 'DU BIST DRAN' : ''}</div>
                </motion.button>
              )
            })}
          </div>
        )}

        {/* Laufende Spiele */}
        {games.length > 0 && (
          <div className="mt-2">
            <div className="flex items-center justify-between px-1 mb-2">
              <div className="font-black text-lg">Laufende Spiele</div>
              {myTurn > 0 && <span className="text-xs font-black bg-cyan text-night rounded-full px-2 py-0.5">{myTurn}× du bist dran</span>}
            </div>
            <div className="flex flex-col gap-2">
              {games.map((g) => {
                const opp = g.game_players.find((p) => p.user_id !== me)
                const n = g.game_players.length
                const mine = g.game_players.find((p) => p.user_id === me)
                const turn = isMyTurn(g)
                return (
                  <motion.button
                    key={g.id}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => nav(`/game/${g.id}`)}
                    className={`glass rounded-2xl p-3 flex items-center gap-3 text-left ${turn ? 'ring-2 ring-cyan' : ''}`}
                  >
                    <div className="w-11 h-11 rounded-xl bg-hertha/40 grid place-items-center text-xl">
                      {g.mode === 'solo' ? '🎯' : g.status === 'waiting' ? '⏳' : g.mode === 'async' ? '🕐' : '⚔️'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-bold truncate">
                        {g.mode === 'solo' ? 'Solo-Training' : g.status === 'waiting' ? `Wartet auf ${g.max_players > 2 ? 'Mitspieler' : 'Kumpel'} · ${g.code}` : `${g.mode === 'async' ? 'Unabhängig' : 'Live'} ${n > 2 ? `· ${n}er-Runde` : `vs ${opp?.profiles.display_name ?? '?'}`}`}
                      </div>
                      <div className="text-xs text-muted">
                        {g.mode === 'async' && opp
                          ? (n > 2 ? `Du ${filled(g, me)}/13 · ${g.game_players.filter((p) => p.user_id !== me && filled(g, p.user_id) === 13).length}/${n - 1} Gegner fertig` : `Du ${filled(g, me)}/13 · ${opp.profiles.display_name} ${filled(g, opp.user_id)}/13 · Punkte verdeckt`)
                          : n > 2 ? `Runde ${Math.min(g.round, 13)}/13 · ${g.game_players.map((p) => p.profiles.display_name).join(', ')}`
                          : `Runde ${Math.min(g.round, 13)}/13 · ${mine?.total ?? 0}${opp ? ` : ${opp.total}` : ''} Punkte`}
                      </div>
                    </div>
                    <div className={`text-xs font-black ${turn ? 'text-cyan' : 'text-muted'}`}>{turn ? 'DU BIST DRAN' : g.status === 'waiting' ? '' : 'wartet'}</div>
                  </motion.button>
                )
              })}
            </div>
          </div>
        )}

        {/* Weitere Modi */}
        <div className="font-black text-lg px-1 mt-2">Mehr Modi</div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { k: 'solo', icon: '🎯', t: 'Solo', s: 'zählt in Stats', on: () => create('solo') },
            { k: 'bot', icon: '🤖', t: 'Gegen Bot', s: 'offline', on: () => nav('/local/bot') },
            { k: 'pass', icon: '📱', t: 'Pass & Play', s: 'ein Handy', on: () => nav('/local/pass') },
          ].map((m) => (
            <motion.button key={m.k} whileTap={{ scale: 0.95 }} onClick={m.on} data-testid={`mode-${m.k}`} className="glass rounded-2xl p-3 flex flex-col items-start gap-1 text-left">
              <span className="text-2xl">{m.icon}</span>
              <span className="font-black text-sm">{m.t}</span>
              <span className="text-[10px] text-muted">{m.s}</span>
            </motion.button>
          ))}
        </div>

        <button onClick={() => setSheet('duel')} className="text-xs text-muted underline underline-offset-4 mt-1 self-center">
          Regeln: Extra-Kniffel {rules.extraBonus ? 'an' : 'aus'} · Joker {rules.joker ? 'an' : 'aus'}
        </button>
      </div>

      <Sheet open={sheet === 'duel'} onClose={() => setSheet(null)} title="Spiel mit Code">
        <p className="text-sm text-muted mb-2">Du bekommst einen 4-stelligen Code – schick ihn deinen Kumpels (oder teil den Link direkt per WhatsApp).</p>
        <ModePicker mode={duelMode} setMode={setDuelMode} />
        <div className="mb-3">
          <div className="text-sm font-bold mb-1.5">Wie viele Spieler?</div>
          <div className="flex gap-1.5">
            {[2, 3, 4, 5, 6].map((n) => (
              <button key={n} type="button" onClick={() => setMaxPlayers(n)} data-testid={`players-${n}`}
                className={`flex-1 h-11 rounded-xl font-black ${maxPlayers === n ? 'bg-gold text-night' : 'bg-white/10'}`}>{n}</button>
            ))}
          </div>
          {maxPlayers > 2 && <div className="text-[11px] text-muted mt-1">Du startest die Runde, sobald alle drin sind (oder früher).</div>}
        </div>
        <RulesBox rules={rules} setRules={setRules} />
        <motion.button whileTap={{ scale: 0.97 }} disabled={busy} onClick={() => createGroup(duelMode, [], maxPlayers)} data-testid="create-duel" className="w-full h-14 mt-4 rounded-2xl btn-primary font-black text-lg">
          Spiel erstellen
        </motion.button>
      </Sheet>

      <Sheet open={sheet === 'challenge'} onClose={() => setSheet(null)} title="Kumpel herausfordern">
        <p className="text-sm text-muted mb-3">Wähl bis zu 5 Kumpels – das Spiel startet sofort, alle bekommen’s direkt angezeigt.</p>
        <ModePicker mode={duelMode} setMode={setDuelMode} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Benutzername suchen…"
          data-testid="search-user"
          autoCapitalize="none"
          className="w-full h-12 rounded-2xl glass px-4 font-semibold outline-none focus:ring-2 ring-cyan"
        />
        <div className="flex flex-col gap-2 mt-3">
          {(q.trim().length >= 2 ? found.map((f) => ({ id: f.id, name: f.display_name })) : recent).map((f) => (
            <button key={f.id} disabled={busy} onClick={() => togglePick(f)} data-testid={`challenge-${f.name}`}
              className={`glass rounded-2xl p-3 flex items-center gap-3 ${picked.some((x) => x.id === f.id) ? 'ring-2 ring-cyan' : ''}`}>
              <span className="w-9 h-9 rounded-full bg-hertha grid place-items-center font-black">{f.name[0]?.toUpperCase()}</span>
              <span className="flex-1 text-left font-bold">{f.name}</span>
              <span className={`w-7 h-7 rounded-full grid place-items-center font-black text-sm ${picked.some((x) => x.id === f.id) ? 'bg-cyan text-night' : 'bg-white/10'}`}>
                {picked.some((x) => x.id === f.id) ? '✓' : '+'}
              </span>
            </button>
          ))}
          {q.trim().length >= 2 && found.length === 0 && <div className="text-sm text-muted text-center py-3">Niemand gefunden</div>}
          {q.trim().length < 2 && recent.length === 0 && <div className="text-sm text-muted text-center py-3">Tipp den Namen deines Kumpels ein</div>}
        </div>
        <div className="mt-4"><RulesBox rules={rules} setRules={setRules} /></div>
        <div className="sticky bottom-0 pt-3 pb-1 bg-gradient-to-t from-[#04193a] via-[#04193a] to-transparent">
          {picked.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {picked.map((p) => (
                <button key={p.id} onClick={() => togglePick(p)} className="text-xs font-bold bg-cyan/20 border border-cyan/50 rounded-full px-2.5 py-1">{p.name} ✕</button>
              ))}
            </div>
          )}
          <motion.button whileTap={{ scale: 0.97 }} disabled={busy || picked.length === 0} onClick={() => createGroup(duelMode, picked.map((p) => p.id))}
            data-testid="challenge-go" className="w-full h-14 rounded-2xl btn-primary font-black text-lg disabled:opacity-40">
            {picked.length === 0 ? 'Kumpels auswählen' : picked.length === 1 ? `⚔️ Los gegen ${picked[0].name}` : `⚔️ Los – ${picked.length + 1}er-Runde`}
          </motion.button>
        </div>
      </Sheet>
    </Page>
  )
}

function RulesBox({ rules, setRules }: { rules: Rules; setRules: (r: Rules) => void }) {
  return (
    <div className="glass rounded-2xl px-4 divide-y divide-white/10">
      <Toggle on={rules.extraBonus} onChange={(v) => setRules({ ...rules, extraBonus: v })} label="Extra-Kniffel-Bonus" hint="Jeder weitere Kniffel +100 (wenn Kniffel-Feld 50 hat)" />
      <Toggle on={rules.joker} onChange={(v) => setRules({ ...rules, joker: v })} label="Joker-Regel" hint="Weiterer Kniffel zählt als Full House / Straße" />
    </div>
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

function ModePicker({ mode, setMode }: { mode: 'duel' | 'async'; setMode: (m: 'duel' | 'async') => void }) {
  const opts = [
    { k: 'duel' as const, icon: '🔴', t: 'Live', d: 'Zug um Zug, ihr seht jeden Wurf' },
    { k: 'async' as const, icon: '⏳', t: 'Unabhängig', d: 'Jeder spielt, wann er will – Auflösung am Ende' },
  ]
  return (
    <div className="grid grid-cols-2 gap-2 mb-3">
      {opts.map((o) => (
        <button key={o.k} type="button" onClick={() => setMode(o.k)} data-testid={`duelmode-${o.k}`}
          className={`rounded-2xl p-3 text-left border-2 transition-colors ${mode === o.k ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>
          <div className="font-black">{o.icon} {o.t}</div>
          <div className="text-[11px] text-muted leading-tight mt-0.5">{o.d}</div>
        </button>
      ))}
    </div>
  )
}
