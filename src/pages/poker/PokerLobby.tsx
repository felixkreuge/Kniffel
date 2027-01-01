import { GameRowCard, QuitInfo, QuitSheet, quitMatch } from '../../components/Quit'
// Poker im Casino: laufende Tische, neuer Tisch, mit Code dazu, Rangfolge der Blätter
import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CoinPill } from '../../components/Coins'
import { Page, Sheet, TopBar, useToast } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { PTABLES } from '../../lib/cosmetics'
import type { Mate } from '../../lib/friends'
import { useGear } from '../../lib/gear'
import { onLive, soon } from '../../lib/live'
import { supabase } from '../../lib/supabase'
import { GAMES, type Match } from '../match/types'
import type { PState } from './logic'
import { PokerBoard } from './Board'
import { PCard, RankingSheet, fmt } from './parts'
import { PokerSetup, type Who } from './Setup'

type Row = Match & { match_players: { user_id: string; is_bot: boolean; profiles: { display_name: string } }[] }
interface Stat { played: number; wins: number; pot: number; detail: { kpis: { label: string; value: string }[]; records: { label: string; value: string }[] } | null }

export function PokerLobby() {
  const { profile } = useAuth()
  const me = profile!.id
  const nav = useNavigate(), toast = useToast()
  const from = useLocation().state as { who?: Who; friend?: Mate } | null
  const [who, setWho] = useState<Who | null>(from?.who ?? null)
  const [rows, setRows] = useState<Row[]>([])
  const [stat, setStat] = useState<Stat | null>(null)
  const [code, setCode] = useState('')
  const [quit, setQuit] = useState<QuitInfo | null>(null)
  const [ranks, setRanks] = useState(false)
  const [rules, setRules] = useState(false)
  const t = PTABLES[useGear('ptable')]

  const load = useCallback(async () => {
    const { data } = await supabase.from('matches').select('*, match_players!inner(user_id), all:match_players(user_id, is_bot, profiles(display_name))').eq('game', 'poker').in('status', ['waiting', 'playing']).eq('match_players.user_id', me).order('updated_at', { ascending: false }).limit(10)
    setRows(((data ?? []) as unknown as (Row & { all: Row['match_players'] })[]).map((r) => ({ ...r, match_players: r.all })).filter((r) => !(r.state as Partial<PState>).p?.[me]?.left))
  }, [me])
  useEffect(() => {
    load()
    supabase.rpc('match_stats', { p_game: 'poker' }).then(({ data }) => setStat(data as Stat | null))
    const again = soon(load)
    return onLive((e) => { if (!e || e.table === 'matches') again() })
  }, [load])
  const join = () => { const c = code.trim(); if (c.length < 4) { toast('Gib den Code vom Tisch ein', 'error'); return } nav(`/join/${c}`) }

  return (
    <Page nav={false}>
      <TopBar back="/casino" title="Poker" right={<CoinPill value={profile!.coins} />} />
      <div className="px-4 pb-10 flex flex-col gap-3" data-testid="poker-lobby">
        <div className="relative h-44 rounded-[88px] p-2.5 shadow-xl" style={{ background: t.rail }}>
          <div className="w-full h-full rounded-[78px] grid place-items-center overflow-hidden" style={{ background: t.felt }}>
            <div className="flex flex-col items-center gap-2">
              <div className="flex gap-1">{[0, 12, 11, 10, 9].map((c, i) => <motion.div key={c} initial={{ y: -40, opacity: 0, rotate: -20 }} animate={{ y: Math.abs(i - 2) * 3, opacity: 1, rotate: (i - 2) * 5 }} transition={{ delay: 0.08 * i }}><PCard c={c} w={46} /></motion.div>)}</div>
              <div className="text-sm font-black text-white drop-shadow">Texas Hold’em · bis 6 Leute</div>
            </div>
          </div>
        </div>

        {rows.length > 0 && (
          <section data-testid="poker-tables">
            <div className="font-black text-lg px-1 mb-2">Deine Tische</div>
            <div className="flex flex-col gap-2">
              {rows.map((r) => {
                const st = r.state as unknown as PState, turn = r.status === 'playing' && GAMES.poker.homeTurn(r, me)
                return (
                  <GameRowCard key={r.id} id={r.id} turn={turn} onOpen={() => nav(`/match/${r.id}`)} onQuit={() => setQuit(quitMatch(r, r.match_players, me))}>
                    <span className="flex-1 min-w-0"><span className="block font-bold truncate">{r.match_players.filter((p) => p.user_id !== me).map((p) => p.profiles.display_name).join(', ') || 'Noch keiner da'}</span>
                      <span className="block text-xs text-muted">{r.status === 'waiting' ? `Wartet · Code ${r.code}` : `Hand ${st.hand} · Blinds ${fmt(st.sb)}/${fmt(st.bb)} · ${fmt(st.p?.[me]?.stack ?? 0)} Chips`}</span></span>
                    <span className={`shrink-0 max-w-14 text-center leading-tight text-xs font-black ${turn ? 'text-cyan' : 'text-muted'}`}>{turn ? 'DU BIST DRAN' : ''}</span>
                  </GameRowCard>
                )
              })}
            </div>
          </section>
        )}

        <motion.button whileTap={{ scale: 0.97 }} onClick={() => setWho('friends')} data-testid="poker-friends" className="h-16 rounded-2xl btn-gold font-black text-xl">Mit Kumpels spielen</motion.button>
        <div className="grid grid-cols-2 gap-2">
          <motion.button whileTap={{ scale: 0.97 }} onClick={() => setWho('bots')} data-testid="poker-vs-bots" className="h-14 rounded-2xl btn-primary font-black">🤖 Gegen Bots</motion.button>
          <motion.button whileTap={{ scale: 0.97 }} onClick={() => setWho('code')} data-testid="poker-code" className="h-14 rounded-2xl btn-white font-black">🔗 Tisch mit Code</motion.button>
        </div>
        <form className="glass rounded-2xl p-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); join() }}>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))} placeholder="Code vom Tisch" aria-label="Code vom Tisch" data-testid="poker-join-code" className="flex-1 min-w-0 h-12 rounded-xl bg-white/10 px-3 font-mono font-black tracking-widest outline-none focus:ring-2 ring-cyan placeholder:tracking-normal placeholder:font-sans" />
          <button type="submit" data-testid="poker-join" className="h-12 px-4 rounded-xl bg-white/15 font-black">Hinsetzen</button>
        </form>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setRanks(true)} data-testid="lobby-ranks" className="glass rounded-2xl p-3 text-left"><span className="block text-2xl">🏅</span><span className="block font-black">Was schlägt was?</span><span className="block text-xs text-muted">Alle Blätter der Reihe nach</span></button>
          <button type="button" onClick={() => setRules(true)} data-testid="lobby-rules" className="glass rounded-2xl p-3 text-left"><span className="block text-2xl">📖</span><span className="block font-black">So geht Poker</span><span className="block text-xs text-muted">Regeln in zwei Minuten</span></button>
          <button type="button" onClick={() => nav('/shop', { state: { tab: 'saal' } })} data-testid="lobby-shop" className="glass rounded-2xl p-3 text-left col-span-2 flex items-center gap-3"><span className="flex -space-x-3"><PCard w={26} back="casino" /><PCard w={26} back="soelden" /><PCard c={25} w={26} deck="gold" /></span><span><span className="block font-black">Tisch & Karten gestalten</span><span className="block text-xs text-muted">Filz, Kartenblatt und Rückseiten im Shop</span></span></button>
        </div>

        {stat && stat.played > 0 && (
          <div className="grid grid-cols-3 gap-2" data-testid="poker-stat">
            {[['Partien', String(stat.played)], ['Siege', String(stat.wins)], ['Coins', `${stat.pot > 0 ? '+' : ''}${fmt(stat.pot)}`], ...(stat.detail?.kpis.slice(0, 2).map((k) => [k.label, k.value]) ?? []), ['Bestes Blatt', stat.detail?.records[0]?.value ?? '–']].map(([l, v]) => (
              <div key={l} className="glass rounded-2xl p-2.5"><div className="text-[11px] text-muted font-semibold leading-tight">{l}</div><div className="font-black leading-tight mt-0.5">{v}</div></div>
            ))}
          </div>
        )}
        <PokerBoard />
        <p className="text-xs text-muted text-center px-6">Nur Spielgeld. Gemischt und gegeben wird auf dem Server, keiner sieht fremde Karten.</p>
      </div>
      <PokerSetup who={who} friend={from?.friend} onClose={() => setWho(null)} />
      <QuitSheet info={quit} onClose={() => setQuit(null)} onDone={() => { toast('Partie abgebrochen'); load() }} />
      <RankingSheet open={ranks} onClose={() => setRanks(false)} />
      <Sheet open={rules} onClose={() => setRules(false)} title="📖 So geht Poker">
        <ol className="flex flex-col gap-2 pb-3">{GAMES.poker.rules.map((r, i) => <li key={i} className="flex gap-3 text-sm leading-snug"><span className="w-6 h-6 shrink-0 rounded-full bg-hertha grid place-items-center text-xs font-black">{i + 1}</span><span>{r}</span></li>)}</ol>
      </Sheet>
    </Page>
  )
}
