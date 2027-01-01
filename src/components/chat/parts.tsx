import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { errText, supabase } from '../../lib/supabase'
import { fx } from '../../lib/fx'
import { ChatCard, ChatMember, ChatMsg, ResultRow, gameLabel } from '../../lib/chatText'
import { photo, photoNow, useChats } from '../../lib/chats'
import { chatTitle } from '../../lib/chatText'
import { useAuth } from '../../lib/auth'
import { FaceDot } from '../Avatar'
import { CoinIcon } from '../Coins'
import { gradOf } from '../Friends'
import { Sheet, Spinner, useToast } from '../ui'

/** Kreis in der Farbe der Person */
export const Face = ({ id, name, className = 'w-8 h-8 text-sm' }: { id: string; name?: string | null; className?: string }) => <FaceDot id={id} name={name} className={`bg-gradient-to-br ${gradOf(id)} ${className}`} />

/** Gesichter der Runde, leicht übereinander */
export function Faces({ members, me, max = 3, size = 'w-9 h-9 text-sm' }: { members: ChatMember[]; me: string; max?: number; size?: string }) {
  const o = members.filter((m) => m.id !== me), show = (o.length ? o : members).slice(0, max)
  return (
    <span className="flex shrink-0 -space-x-3.5" aria-hidden>
      {show.map((m) => <span key={m.id} className={`relative rounded-full ring-2 ring-navy ${m.online ? '' : 'opacity-70'}`}><Face id={m.id} name={m.name} className={size} /></span>)}
    </span>
  )
}

/** „Wer macht mit?“: steht im Chat und zählt von selbst mit */
export function GameCard({ m, me }: { m: ChatMsg; me: string }) {
  const nav = useNavigate(), toast = useToast()
  const [busy, setBusy] = useState(false)
  const d = m.data as ChatCard, g = gameLabel(d)
  const players = d.players ?? [], inside = players.some((p) => p.id === me), host = d.host === me, left = d.max - players.length
  const to = `/${d.src}/${d.id}`
  const call = async (fn: string, args: Record<string, unknown>, then?: () => void) => {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) toast(errText(error), 'error'); else { fx.score(); then?.() }
  }
  const btn = 'h-12 rounded-xl font-black disabled:opacity-40 flex items-center justify-center gap-1'
  return (
    <div className="w-[272px] max-w-full rounded-2xl overflow-hidden bg-[#06264f] border border-white/15 text-left" data-testid="chat-game" data-status={d.status}>
      <div className={`relative bg-gradient-to-br ${g.grad} px-3 py-2.5 overflow-hidden`}>
        <span className="absolute -right-1 -top-2 text-6xl opacity-35" aria-hidden>{g.icon}</span>
        <div className="text-xs font-bold text-white/85">{host ? 'Du willst spielen' : `${m.name} will spielen`}</div>
        <div className="font-black text-lg leading-tight">{g.name}</div>
        <div className="text-xs font-bold text-white/85 flex items-center gap-1">{d.mode === 'async' ? '⏳ Jeder, wann er will' : '🔴 Live'}{d.stake > 0 && <span className="flex items-center gap-1">· <CoinIcon size={12} /> {d.stake} Einsatz</span>}</div>
      </div>
      <div className="p-3 flex flex-col gap-2.5">
        {d.status !== 'gone' && d.status !== 'aborted' && (
          <div className="flex items-center gap-1.5">
            {players.slice(0, 6).map((p) => <motion.span key={p.id} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', damping: 14 }}><Face id={p.id} name={p.name} className={`w-8 h-8 text-sm ${d.winners?.includes(p.id) ? 'ring-2 ring-gold' : ''}`} /></motion.span>)}
            {d.status === 'waiting' && Array.from({ length: Math.max(0, left) }, (_, i) => <span key={i} className="w-8 h-8 rounded-full border-2 border-dashed border-white/25" />)}
            <span className="flex-1 text-right text-xs font-bold text-muted" data-testid="chat-game-count">{d.status === 'waiting' ? `${players.length} von ${d.max}` : ''}</span>
          </div>
        )}
        {d.status === 'waiting' && (inside ? <>
          {host && d.max > 2 && players.length > 1 && <button type="button" disabled={busy} onClick={() => call(d.src === 'game' ? 'start_game' : 'match_start', { [d.src === 'game' ? 'p_game' : 'p_id']: d.id }, () => nav(to))} data-testid="chat-game-start" className={`${btn} btn-gold`}>Jetzt zu {players.length === 2 ? 'zweit' : players.length === 3 ? 'dritt' : players.length === 4 ? 'viert' : 'fünft'} starten</button>}
          <button type="button" onClick={() => nav(to)} data-testid="chat-game-open" className={`${btn} bg-white/10`}>{host && players.length < 2 ? 'Warteraum öffnen' : 'Du bist dabei ✓ Zum Tisch'}</button>
        </> : <button type="button" disabled={busy || left <= 0} onClick={() => call('join_any', { p_code: d.code })} data-testid="chat-game-join" className={`${btn} btn-primary`}>{d.stake > 0 ? <>Mitmachen für {d.stake} <CoinIcon size={16} /></> : 'Ich bin dabei!'}</button>)}
        {d.status === 'playing' && (inside
          ? <motion.button type="button" animate={{ scale: [1, 1.03, 1] }} transition={{ repeat: 4, duration: 0.8 }} onClick={() => nav(to)} data-testid="chat-game-open" className={`${btn} btn-gold`}>Es läuft, zum Tisch ➜</motion.button>
          : <div className="text-sm font-bold text-cyan">🔴 Läuft gerade</div>)}
        {d.status === 'finished' && <div className="text-sm font-bold">{d.winners?.length ? <span className="text-gold">🏆 {players.filter((p) => d.winners.includes(p.id)).map((p) => (p.id === me ? 'Du' : p.name)).join(' & ')}</span> : 'Unentschieden'}</div>}
        {(d.status === 'aborted' || d.status === 'gone') && <div className="text-sm font-bold text-muted">Abgesagt</div>}
      </div>
    </div>
  )
}

/** Geteiltes Ergebnis */
export function ResultCard({ m, me }: { m: ChatMsg; me: string }) {
  const g = gameLabel(m.data), list = (m.data.list ?? []) as ResultRow[]
  const draw = list.length > 1 && !list.some((r) => r.win)
  return (
    <div className="w-[272px] max-w-full rounded-2xl overflow-hidden bg-[#06264f] border border-gold/40 text-left" data-testid="chat-result">
      <div className="px-3 py-2 bg-gold/15 flex items-center gap-2"><span className="text-xl" aria-hidden>{g.icon}</span><span className="flex-1 font-black leading-tight">{g.name}</span><span className="text-xs font-bold text-gold">{draw ? 'Unentschieden' : 'Ergebnis'}</span></div>
      <div className="p-2 flex flex-col gap-1">
        {list.map((r, i) => (
          <div key={r.id ?? `g${i}`} className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${r.win ? 'bg-gold/15' : ''}`}>
            {r.id ? <Face id={r.id} name={r.name} className="w-7 h-7 text-xs" /> : <span className="w-7 h-7 rounded-full bg-white/10 grid place-items-center text-xs font-black">{r.name[0]}</span>}
            <span className="flex-1 min-w-0 truncate font-bold text-sm">{r.id === me ? 'Du' : r.name}{r.win && ' 👑'}{r.out && ' 🏳️'}{r.loser && ' 🍺'}</span>
            {r.score !== null && r.score !== undefined ? <span className="font-mono font-black">{r.score}</span> : r.place ? <span className="text-sm font-black text-muted">{r.place}. Platz</span> : null}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Foto in der Blase: erst die winzige Vorschau, dann scharf. Der Platz steht von Anfang an fest */
export function Photo({ m, onOpen }: { m: ChatMsg; onOpen: (img: string) => void }) {
  const [img, setImg] = useState<string | null>(() => photoNow(m.id))
  const [lost, setLost] = useState<'net' | 'gone' | null>(null)
  const [nr, setNr] = useState(0)
  useEffect(() => {
    let off = false
    setLost(null)
    photo(m.id).then((p) => { if (off) return; if (p) setImg(p); else if (!m.state) setLost('gone') }).catch(() => { if (!off) setLost('net') })
    return () => { off = true }
  }, [m.id, m.state, nr])
  const w = m.data.w || 4, h = m.data.h || 3, k = Math.min(260 / w, 320 / h), W = Math.max(120, w * k), H = Math.max(90, h * k)
  return (
    <button type="button" onClick={() => (img ? onOpen(img) : lost === 'net' && setNr(nr + 1))} aria-label="Foto groß ansehen" data-testid="chat-photo" className="relative block overflow-hidden rounded-xl bg-black/30 max-w-full" style={{ width: W, aspectRatio: `${W} / ${H}` }}>
      {m.data.thumb && <img src={m.data.thumb} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover scale-110" style={{ filter: 'blur(8px)' }} />}
      {img && <img src={img} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" />}
      {!img && <span className="absolute inset-0 grid place-items-center text-sm font-bold">{lost === 'gone' ? 'Foto ist nicht mehr da' : lost ? 'Nochmal laden ↻' : <Spinner />}</span>}
      {m.state === 'send' && <span className="absolute inset-0 grid place-items-center bg-black/40"><Spinner /></span>}
    </button>
  )
}

/** Nach dem Spiel: Ergebnis in einen Chat stellen. Ohne offenen Chat gibt es den Knopf nicht */
export function ShareResult({ src, id }: { src: 'game' | 'match'; id: string }) {
  const me = useAuth().profile!.id, chats = useChats(), nav = useNavigate(), toast = useToast()
  const [pick, setPick] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!chats?.length) return null
  const send = async (chat: string) => {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.rpc('chat_result', { p_chat: chat, p_kind: src, p_id: id })
    setBusy(false); setPick(false)
    if (error && !/schon im Chat/.test(error.message)) { toast(errText(error), 'error'); return }
    fx.score(); setDone(chat)
  }
  return (<>
    <button type="button" disabled={busy} onClick={() => (done ? nav(`/chat/${done}`) : chats.length > 1 ? setPick(true) : send(chats[0].id))} data-testid="share-result" className={`min-h-12 rounded-2xl font-bold disabled:opacity-40 ${done ? 'bg-win/20 text-win' : 'bg-white/10'}`}>{done ? 'Steht im Chat ✓ Ansehen' : '💬 Ergebnis in den Chat'}</button>
    <Sheet open={pick} onClose={() => setPick(false)} title="In welchen Chat?">
      <div className="flex flex-col gap-2 pb-3">
        {chats.map((c) => <button key={c.id} type="button" disabled={busy} onClick={() => send(c.id)} className="min-h-14 rounded-2xl bg-white/8 px-3 flex items-center gap-3 text-left"><Faces members={c.members} me={me} /><span className="flex-1 min-w-0 truncate font-bold">{chatTitle(c, me)}</span></button>)}
      </div>
    </Sheet>
  </>)
}
