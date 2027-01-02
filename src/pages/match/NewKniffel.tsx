import { FaceDot } from '../../components/Avatar'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { errText, supabase } from '../../lib/supabase'
import { Sheet, Toggle, useToast } from '../../components/ui'
import { Rules, newRules } from '../../lib/scoring'
import { ExtraToggle, loadRules, loadSixExtra, saveRules, saveSixExtra } from './rulesStore'
import { Mate, findPlayers, loadMates } from '../../lib/friends'
import { SecretToggle } from '../../components/ZettelSettings'
import { useSecret, withSecret } from '../../lib/secret'
import { OnlineDot } from '../../components/Friends'
import type { ZettelStart } from '../zettel/Setup'
import { GAMES, GameKind } from './types'

export type KniffelKind = 'kniffel' | 'kniffel6'
export type SaalKind = KniffelKind | GameKind

export const isKniffelKind = (k: SaalKind): k is KniffelKind => k === 'kniffel' || k === 'kniffel6'

type TileInfo = Pick<(typeof GAMES)[GameKind], 'name' | 'icon' | 'grad' | 'sub' | 'min' | 'max'>
const KNIFFEL: Record<KniffelKind, TileInfo> = {
  kniffel: { name: 'Kniffel', icon: '🎲', grad: 'from-[#2b8cff] to-[#005ca9]', sub: 'Der Klassiker mit 5 Würfeln', min: 1, max: 6 },
  kniffel6: { name: '6er-Kniffel', icon: '🎲', grad: 'from-[#ffb020] to-[#8a4b00]', sub: '6 Würfel, 22 Felder', min: 1, max: 6 },
}
const infoOf = (k: SaalKind): TileInfo => (isKniffelKind(k) ? KNIFFEL[k] : GAMES[k])

/** Alle Spiele als Kacheln – für Saal und Spielauswahl */
export function GameTiles({ disabled, friend, onPick, prefix }: { disabled: Set<string>; friend?: boolean; onPick: (k: SaalKind) => void; prefix: string }) {
  const kinds: SaalKind[] = ['kniffel', 'kniffel6', ...(Object.keys(GAMES) as GameKind[]).filter((k) => !disabled.has(k) && (k !== 'poker' || prefix !== 'saal'))] // Poker wohnt im Casino, herausfordern geht überall
  return (
    <div className="grid grid-cols-2 gap-2">
      {kinds.map((k) => {
        const g = infoOf(k)
        return (
          <motion.button key={k} type="button" whileTap={{ scale: 0.95 }} onClick={() => onPick(k)} data-testid={`${prefix}-${k}`}
            className={`relative overflow-hidden rounded-2xl p-3 h-24 text-left bg-gradient-to-br ${g.grad} shadow-lg`}>
            <div className="absolute right-2 top-1 text-4xl">{g.icon}{k === 'kniffel6' && <span className="absolute right-full top-1.5 mr-0.5 text-xl font-black italic">6×</span>}</div>
            <div className="absolute bottom-2 left-3 right-2">
              <div className="font-black leading-tight">{g.name}</div>
              <div className="text-[10px] text-white/75 leading-tight">{g.min === g.max ? `${g.min} Spieler` : `${friend ? Math.max(2, g.min) : g.min}–${g.max} Spieler`}</div>
            </div>
          </motion.button>
        )
      })}
    </div>
  )
}

/** Kumpel angetippt: Was wollt ihr zocken? */
export function GamePicker({ friend, disabled, onPick, onClose }: { friend: Mate | null; disabled: Set<string>; onPick: (k: SaalKind) => void; onClose: () => void }) {
  return (
    <Sheet open={!!friend} onClose={onClose} title={friend ? `⚔️ Gegen ${friend.name}` : ''}>
      <p className="text-sm text-muted mb-3">Was wollt ihr zocken?</p>
      <GameTiles disabled={disabled} friend onPick={onPick} prefix="pick" />
    </Sheet>
  )
}

/** Spiel aus einem Gruppenchat: n = Leute im Chat, done bekommt das angelegte Spiel und stellt die Karte rein */
export interface FromChat { n: number; done: (id: string) => void }
const CHAT_MAX = (n: number, max: number, min = 2) => Math.max(min, Math.min(max, n))
export { CHAT_MAX }

type KMode = 'duel' | 'async' | 'solo' | 'bot' | 'pass' | 'paper'
const MODES: { k: KMode; t: string; d: string }[] = [
  { k: 'duel', t: '🔴 Live', d: 'Zug um Zug, ihr seht jeden Wurf' },
  { k: 'async', t: '⏳ Unabhängig', d: 'Jeder spielt, wann er will – Auflösung am Ende' },
  { k: 'bot', t: '🤖 Gegen Bot', d: 'Jeder Sieg bringt Coins' },
  { k: 'pass', t: '📱 Pass & Play', d: 'Ein Handy für alle, ohne Coins' },
  { k: 'solo', t: '🎯 Solo', d: 'Allein auf Punktejagd, zählt in Stats' },
  { k: 'paper', t: '📝 Zettel', d: 'Echte Würfel, Punkte in der App' },
]

export function NewKniffelSheet({ kind, friend, chat, onClose }: { kind: KniffelKind | null; friend?: Mate; chat?: FromChat; onClose: () => void }) {
  const { profile } = useAuth()
  const me = profile!.id
  const nav = useNavigate()
  const toast = useToast()
  const six = kind === 'kniffel6'
  const [mode, setMode] = useState<KMode>('duel')
  const [classic, setClassic] = useState<Rules>(loadRules)
  const [sixExtra, setSixExtra] = useState(loadSixExtra)
  const [max, setMax] = useState(2)
  const [picked, setPicked] = useState<{ id: string; name: string }[]>([])
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Mate[]>([])
  const [recent, setRecent] = useState<Mate[]>([])
  const [busy, setBusy] = useState(false)
  const secret = useSecret()
  const rules = withSecret(six ? newRules(true, sixExtra) : classic, secret && mode !== 'solo')

  useEffect(() => {
    if (!kind) return
    setPicked(friend ? [friend] : []); setQ('')
    try { setMode(localStorage.getItem('kniffel-duelmode') === 'async' ? 'async' : 'duel') } catch { setMode('duel') }
    if (chat) setMax(CHAT_MAX(chat.n, 6)); else loadMates().then(setRecent)
  }, [kind, friend]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => saveRules(classic), [classic])
  useEffect(() => saveSixExtra(sixExtra), [sixExtra])
  useEffect(() => {
    if (!kind || q.trim().length < 2) { setFound([]); return }
    const t = setTimeout(async () => {
      setFound(await findPlayers(q, me, 8))
    }, 250)
    return () => clearTimeout(t)
  }, [q, kind, me])

  const pickMode = (m: KMode) => {
    setMode(m)
    if (m === 'duel' || m === 'async') try { localStorage.setItem('kniffel-duelmode', m) } catch { /* egal */ }
  }
  const toggle = (f: { id: string; name: string }) => setPicked((ps) =>
    ps.some((p) => p.id === f.id) ? ps.filter((p) => p.id !== f.id) : ps.length >= 5 ? ps : [...ps, f])
  const call = async (fn: string, args: Record<string, unknown>) => {
    if (busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) { toast(errText(error), 'error'); return }
    if (chat) { chat.done(data as string); return }
    onClose()
    nav(`/game/${data}`)
  }
  const createGroup = (opponents: string[]) => call('create_group_game', { p_mode: mode, p_rules: rules, p_opponents: opponents.length ? opponents : null, p_max: opponents.length ? 6 : max })
  const start = () => {
    if (mode === 'solo') return call('create_game', { p_mode: 'solo', p_rules: rules, p_opponent: null })
    if (mode === 'bot') return call('kniffel_bot_create', { p_rules: rules })
    onClose()
    if (mode === 'paper') return nav('/zettel/neu', { state: { six, seats: picked } satisfies ZettelStart })
    nav(`/local/${mode}${six ? '?v=six' : ''}`)
  }

  const modes = MODES.filter((m) => (m.k === 'duel' || m.k === 'async' || (!chat && (!friend || m.k === 'paper'))))
  const together = mode === 'duel' || mode === 'async'
  const list: Mate[] = q.trim().length >= 2 ? found : recent
  const title = kind ? `${KNIFFEL[kind].icon} ${KNIFFEL[kind].name}` : ''

  return (
    <Sheet open={!!kind} onClose={onClose} title={title}>
      <div className="flex flex-col gap-3 pb-2" data-testid="new-kniffel">
        <div className="grid grid-cols-2 gap-2">
          {modes.map((o) => (
            <button key={o.k} type="button" onClick={() => pickMode(o.k)} data-testid={`duelmode-${o.k}`}
              className={`rounded-2xl p-3 text-left border-2 transition-colors ${mode === o.k ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/5'}`}>
              <div className="font-black">{o.t}</div>
              <div className="text-[11px] text-muted leading-tight mt-0.5">{o.d}</div>
            </button>
          ))}
        </div>

        {mode !== 'paper' && (
          <div className="glass rounded-2xl px-4 divide-y divide-white/10">
            <ExtraToggle six={six} on={six ? sixExtra : classic.extraBonus} onChange={(v) => (six ? setSixExtra(v) : setClassic({ ...classic, extraBonus: v }))} />
            {!six && <Toggle on={classic.joker} onChange={(v) => setClassic({ ...classic, joker: v })} label="Joker-Regel" hint="Weiterer Kniffel zählt als Full House / Straße" />}
            {mode !== 'solo' && <SecretToggle />}
          </div>
        )}
        {six && (
          <div className="glass rounded-2xl p-3 text-sm" data-testid="six-rules">
            <div className="font-black mb-1">So läuft’s mit 6 Würfeln</div>
            <ul className="text-sm text-muted leading-snug list-disc pl-4 flex flex-col gap-1">
              <li>22 Felder, 3 Würfe pro Zug.</li>
              <li>Kleine Straße (4 in Folge) 30, Große Straße (5) 40, Autobahn (alle 6) 50.</li>
              <li>Full House 25, Großes Full House (4 + 2) 40, Zwei Drillinge 45, Drei Paare 35.</li>
              <li>Paare dürfen gleich sein: 4 Gleiche sind 2 Paare, 4 + 2 zählt also auch als Drei Paare.</li>
              <li>Kniffel (5 Gleiche) 50, 6er-Kniffel 75.</li>
              <li>„10 oder weniger“ und „33 oder mehr“: je 40.</li>
              <li>Pasch und Zwei Paare: alle Würfel zählen. Superchance: alle × 2.</li>
              <li>Oben ab 73 Punkten: +45 Bonus.</li>
            </ul>
          </div>
        )}

        {!together && (
          <motion.button whileTap={{ scale: 0.97 }} disabled={busy} onClick={start} data-testid="kniffel-start" className="h-14 rounded-2xl btn-primary font-black text-lg">
            {mode === 'paper' ? 'Zettel anlegen 📝' : mode === 'bot' ? 'Los gegen Kalle 🤖' : mode === 'pass' ? 'Los – Handy rumgeben 📱' : 'Solo starten 🎯'}
          </motion.button>
        )}

        {together && !chat && (
          <div className="glass rounded-2xl p-3 flex flex-col gap-2">
            <div className="text-sm font-bold">Kumpels direkt einladen (bis 5)</div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name suchen…" data-testid="search-user" autoCapitalize="none"
              className="h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
            {list.map((f) => {
              const on = picked.some((x) => x.id === f.id)
              return (
                <button key={f.id} type="button" disabled={busy} onClick={() => toggle({ id: f.id, name: f.name })} data-testid={`challenge-${f.name}`}
                  className={`h-12 flex items-center gap-2 rounded-xl px-3 ${on ? 'bg-cyan/20 ring-1 ring-cyan' : 'bg-white/5'}`}>
                  <FaceDot id={f.id} name={f.name} />{f.online && <OnlineDot on />}<span className="flex-1 text-left font-bold">{f.name}</span><span className="font-black">{on ? '✓' : '+'}</span>
                </button>
              )
            })}
            {q.trim().length >= 2 && found.length === 0 && <div className="text-sm text-muted text-center py-2">Niemand gefunden</div>}
            {q.trim().length < 2 && recent.length === 0 && <div className="text-sm text-muted text-center py-2">Tipp den Namen deines Kumpels ein</div>}
            {picked.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {picked.map((p) => <button key={p.id} type="button" onClick={() => toggle(p)} className="text-xs font-bold bg-cyan/20 border border-cyan/50 rounded-full px-3 py-2">{p.name} ✕</button>)}
              </div>
            )}
            <motion.button whileTap={{ scale: 0.97 }} disabled={busy || picked.length === 0} onClick={() => createGroup(picked.map((p) => p.id))} data-testid="challenge-go"
              className="h-14 rounded-2xl btn-primary font-black text-lg disabled:opacity-40">
              {picked.length === 0 ? 'Kumpels auswählen' : picked.length === 1 ? `⚔️ Los gegen ${picked[0].name}` : `⚔️ Los – ${picked.length + 1}er-Runde`}
            </motion.button>
          </div>
        )}

        {together && !friend && (
          <div className="glass rounded-2xl p-3 flex flex-col gap-2">
            <div className="text-sm font-bold">{chat ? 'Wie viele können mitspielen?' : '… oder per Link einladen'}</div>
            <div className="flex gap-1.5">
              {[2, 3, 4, 5, 6].map((n) => (
                <button key={n} type="button" onClick={() => setMax(n)} data-testid={`players-${n}`}
                  className={`flex-1 h-12 rounded-xl font-black ${max === n ? 'bg-gold text-night' : 'bg-white/10'}`}>{n}</button>
              ))}
            </div>
            {max > 2 && <div className="text-[11px] text-muted">{chat ? 'Sind alle dabei, geht’s von selbst los. Du kannst auch früher starten.' : 'Du startest die Runde, sobald alle drin sind (oder früher).'}</div>}
            <motion.button whileTap={{ scale: 0.97 }} disabled={busy} onClick={() => createGroup([])} data-testid="create-duel" className="h-14 rounded-2xl btn-white font-black text-lg">
              {chat ? 'In den Chat stellen' : 'Link erstellen'}
            </motion.button>
          </div>
        )}
      </div>
    </Sheet>
  )
}
