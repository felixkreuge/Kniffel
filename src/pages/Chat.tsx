// Gruppenchat: Nachrichten, Antworten, Reaktionen, Fotos, Spiele. Regeln und Rechte: Migration 0047
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { OnlineDot } from '../components/Friends'
import { EMOJIS, PhraseRow } from '../components/GameChat'
import { MatePicker } from '../components/chat/Home'
import { Face, Faces, GameCard, Photo, ResultCard } from '../components/chat/parts'
import { Sheet, Spinner, useToast } from '../components/ui'
import { useAuth } from '../lib/auth'
import { Chat, ChatMember, ChatMsg, atQuery, chatTitle, isBigEmoji, listText, preview, splitText, sysText } from '../lib/chatText'
import { dropFailed, loadMsgs, loadOlder, retry, sendPhoto, sendText, showChat, useChats, useMsgs } from '../lib/chats'
import { Friend, useFriends } from '../lib/friends'
import { fx } from '../lib/fx'
import { liveOk } from '../lib/live'
import { openPhoto, packPhoto } from '../lib/photo'
import { useLongPress } from '../lib/press'
import { errText, supabase } from '../lib/supabase'
import { GameTiles, NewKniffelSheet, SaalKind, isKniffelKind } from './match/NewKniffel'
import { NewMatchSheet } from './match/NewMatch'
import { PokerSetup } from './poker/Setup'

const QUICK = ['👍', '❤️', '😂', '🔥', '😮', '🍀']
/** Zum Eisbrechen im leeren Chat */
const HELLO = ['Moin zusammen! 👋', 'Wer hat Bock? 🎲', 'Erstmal ’n Bier 🍺']
/** Angefangene Nachrichten überleben einen Ausflug auf eine andere Seite */
const drafts = new Map<string, string>()
const day = (at: string) => new Date(at).toDateString()
const clock = (at: string) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
const dayText = (at: string) => {
  const d = new Date(at), y = new Date(); y.setDate(y.getDate() - 1)
  return d.toDateString() === new Date().toDateString() ? 'Heute' : d.toDateString() === y.toDateString() ? 'Gestern' : d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })
}

/** Sichtbarer Bereich ohne Tastatur: sonst schiebt iOS das Eingabefeld aus dem Bild */
function useViewport() {
  const read = () => { const v = window.visualViewport; return { top: v?.offsetTop ?? 0, h: v?.height ?? window.innerHeight } }
  const [box, setBox] = useState(read)
  useEffect(() => {
    const v = window.visualViewport, f = () => setBox(read())
    v?.addEventListener('resize', f); v?.addEventListener('scroll', f); window.addEventListener('resize', f)
    return () => { v?.removeEventListener('resize', f); v?.removeEventListener('scroll', f); window.removeEventListener('resize', f) }
  }, [])
  return box
}

export function ChatPage() {
  const { id = '' } = useParams<{ id: string }>()
  const { profile } = useAuth(), me = profile!.id
  const nav = useNavigate(), toast = useToast()
  const chats = useChats(), chat = chats?.find((c) => c.id === id)
  const was = useRef(false)
  if (chat) was.current = true
  // Beendet, rausgeworfen, abgelaufen oder alter Link
  const gone = chats !== null && !chat
  useEffect(() => {
    if (!gone) return
    const t = setTimeout(() => { toast(was.current ? 'Du bist nicht mehr in diesem Chat' : 'Diesen Chat gibt es nicht mehr'); nav('/', { replace: true }) }, was.current ? 0 : 1200) // frisch gestartet: die Liste kommt gleich
    return () => clearTimeout(t)
  }, [gone, nav, toast])
  useEffect(() => showChat(id), [id])
  useEffect(() => { const t = setInterval(() => { if (!liveOk() && document.visibilityState === 'visible') loadMsgs(id) }, 5000); return () => clearInterval(t) }, [id])
  if (!chat) return <div className="h-dvh grid place-items-center"><Spinner /></div>
  return <Room key={id} chat={chat} me={me} />
}

function Room({ chat, me }: { chat: Chat; me: string }) {
  const nav = useNavigate(), toast = useToast()
  const box = useViewport()
  const data = useMsgs(chat.id), rows = useMemo(() => data?.rows ?? [], [data])
  const [info, setInfo] = useState(false)
  const [menu, setMenu] = useState<ChatMsg | null>(null)
  const [reply, setReply] = useState<ChatMsg | null>(null)
  const [big, setBig] = useState<string | null>(null)
  const [game, setGame] = useState<SaalKind | 'pick' | null>(null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const names = useMemo(() => chat.members.filter((m) => m.id !== me).map((m) => m.name), [chat.members, me])
  const allNames = useMemo(() => chat.members.map((m) => m.name), [chat.members])
  const online = chat.members.filter((m) => m.online && m.id !== me)

  // ── Scrollen: unten bleiben, beim Nachladen nicht springen ──
  const list = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null)
  const low = useRef(true)
  const [far, setFar] = useState(false)
  const [fresh, setFresh] = useState(0)
  const [older, setOlder] = useState(false)
  const firstUnread = useRef<number | null>(null)
  const startRead = useRef(chat.members.find((m) => m.id === me)?.read ?? 0)
  const settled = useRef(false), lastId = useRef(0), firstId = useRef(0), height = useRef(0), glide = useRef(0)
  const down = useCallback((smooth = false) => { const l = list.current; if (!l) return; if (smooth) glide.current = Date.now() + 900; l.scrollTo({ top: l.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); low.current = true; setFar(false); setFresh(0) }, [])
  if (!settled.current && rows.length && firstUnread.current === null) {
    const i = rows.findIndex((m) => m.id > startRead.current && m.user_id !== me && m.kind !== 'sys' && !m.state)
    firstUnread.current = i > 0 ? rows[i].id : 0
  }
  useLayoutEffect(() => {
    const l = list.current
    if (!l || !rows.length) return
    const last = rows[rows.length - 1]
    if (settled.current && rows[0].id < firstId.current) l.scrollTop += l.scrollHeight - height.current // Älteres kam oben dazu: nichts springt
    if (!settled.current) {
      settled.current = true
      const mark = l.querySelector<HTMLElement>('[data-new]')
      if (mark && l.scrollHeight - mark.offsetTop > l.clientHeight) { l.scrollTop = Math.max(0, mark.offsetTop - 60); low.current = false; setFar(true) } else down()
    } else if (low.current || (last.state === 'send' && last.id !== lastId.current)) down()
    else if (last.id > lastId.current && last.user_id !== me && !last.state) setFresh((n) => n + 1)
    lastId.current = last.id; firstId.current = rows[0].id; height.current = l.scrollHeight
  }, [rows, me, down])
  useEffect(() => {
    const o = new ResizeObserver(() => { const l = list.current; if (!l) return; if (low.current && settled.current && Date.now() > glide.current) l.scrollTop = l.scrollHeight; height.current = l.scrollHeight })
    o.observe(list.current!); o.observe(inner.current!)
    return () => o.disconnect()
  }, [])
  const more = async () => { if (older) return; setOlder(true); await loadOlder(chat.id); setOlder(false) }
  const onScroll = () => {
    const l = list.current!, d = l.scrollHeight - l.scrollTop - l.clientHeight
    if (Date.now() < glide.current && d >= 60) return // rollt gerade nach unten
    low.current = d < 60; setFar(d > 240); if (low.current) setFresh(0)
    if (l.scrollTop < 120 && data?.more && !older && settled.current) more()
  }

  // ── „schreibt …“ ──
  const ch = useRef<RealtimeChannel | null>(null), typed = useRef(0)
  const [typing, setTyping] = useState<Record<string, number>>({})
  useEffect(() => {
    const c = supabase.channel(`chat-${chat.id}`, { config: { broadcast: { self: false } } })
    c.on('broadcast', { event: 'typing' }, ({ payload }) => { if (typeof payload?.id === 'string') setTyping((t) => ({ ...t, [payload.id]: Date.now() })) }).subscribe()
    ch.current = c
    const t = setInterval(() => setTyping((x) => { const n = Object.fromEntries(Object.entries(x).filter(([, at]) => Date.now() - at < 4500)); return Object.keys(n).length === Object.keys(x).length ? x : n }), 1000)
    return () => { clearInterval(t); supabase.removeChannel(c); ch.current = null }
  }, [chat.id])
  useEffect(() => { const l = rows[rows.length - 1]; if (l) setTyping((t) => { if (!t[l.user_id]) return t; const { [l.user_id]: _, ...r } = t; return r }) }, [rows])
  const iType = useCallback(() => { if (Date.now() - typed.current > 2500) { typed.current = Date.now(); ch.current?.send({ type: 'broadcast', event: 'typing', payload: { id: me } }) } }, [me])
  const writers = chat.members.filter((m) => typing[m.id] && m.id !== me)

  const say = useCallback(async (p: Promise<string | null>) => { const e = await p; if (e) toast(e, 'error') }, [toast])
  const send = useCallback((t: string) => { fx.hold(); typed.current = 0; say(sendText(chat.id, t, reply ?? undefined)); setReply(null) }, [chat.id, reply, say])
  const react = useCallback(async (m: ChatMsg, e: string) => { fx.tick(); setMenu(null); const { error } = await supabase.rpc('chat_react', { p_id: m.id, p_emoji: e }); if (error) toast(errText(error), 'error') }, [toast])
  const answer = useCallback((m: ChatMsg) => { fx.tick(); setReply(m) }, [])
  const jump = useCallback((mid: number) => {
    const el = list.current?.querySelector<HTMLElement>(`[data-mid="${mid}"]`)
    if (!el) { toast('Die Nachricht ist weiter oben'); return }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: 700, delay: 250 })
  }, [toast])
  const again = useCallback((m: ChatMsg) => say(retry(m)), [say])

  const pickGame = () => {
    setGame('pick')
    supabase.from('match_games').select('id, enabled').then(({ data: g }) => { if (g) setOff(new Set((g as { id: string; enabled: boolean }[]).filter((x) => !x.enabled).map((x) => x.id))) })
  }
  /** Spiel ist angelegt: als Karte in den Chat */
  const posted = (src: 'game' | 'match') => async (gid: string) => {
    setGame(null)
    const { error } = await supabase.rpc('chat_game', { p_chat: chat.id, p_kind: src, p_id: gid })
    if (error) toast(errText(error), 'error'); else { fx.score(); down(true) }
  }

  // Wer hat bis wohin gelesen? Gesicht an der letzten gelesenen Nachricht
  const seen = useMemo(() => {
    const out = new Map<number, ChatMember[]>(), real = rows.filter((m) => !m.state)
    for (const p of chat.members) {
      if (p.id === me) continue
      let at = 0
      for (const m of real) if (m.id <= p.read || m.user_id === p.id) at = m.id
      if (at) out.set(at, [...(out.get(at) ?? []), p])
    }
    return out
  }, [rows, chat.members, me])
  const closeGame = useCallback(() => setGame(null), [])
  const closeInfo = useCallback(() => setInfo(false), [])

  return (
    <div className="fixed inset-x-0 z-20 flex justify-center bg-night/60" style={{ top: box.top, height: box.h }}>
      <div className="w-full max-w-md h-full flex flex-col" data-testid="chat-room">
        <header className="shrink-0 pt-safe px-3 pb-2 flex items-center gap-2 bg-night/80 border-b border-white/10">
          <button type="button" aria-label="Zurück" onClick={() => nav('/')} className="w-12 h-12 -mr-1 grid place-items-center text-3xl font-bold">‹</button>
          <button type="button" onClick={() => setInfo(true)} data-testid="chat-info" className="flex-1 min-w-0 min-h-12 flex items-center gap-3 text-left">
            <Faces members={chat.members} me={me} size="w-10 h-10" />
            <span className="min-w-0 flex-1">
              <span className="block font-black text-lg leading-tight truncate" data-testid="chat-title">{chatTitle(chat, me)}</span>
              <span className={`block text-xs font-bold truncate ${writers.length ? 'text-cyan' : online.length ? 'text-win' : 'text-muted'}`}>
                {writers.length ? `${listText(writers.map((w) => w.name))} ${writers.length === 1 ? 'schreibt' : 'schreiben'} …` : online.length === 0 ? 'Gerade nur du online' : online.length > 3 ? `${online.length} online` : `${listText(online.map((m) => m.name))} online`}
              </span>
            </span>
            <span className="text-xl font-black text-muted px-2" aria-hidden>⋯</span>
          </button>
        </header>

        <div className="relative flex-1 min-h-0">
          <div ref={list} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain px-3" style={{ overflowAnchor: 'none' }} data-testid="chat-list">
            <div ref={inner} className="min-h-full flex flex-col justify-end py-3">
              {!data && <div className="flex-1 grid place-items-center"><Spinner /></div>}
              {data && !data.more && <div className="self-center text-center text-xs text-muted leading-snug max-w-[17rem] py-3">⏳ Der Chat bleibt, solange jemand von euch online ist, und noch eine Stunde danach. Dann ist alles weg.</div>}
              {rows.map((m, i) => {
                const a = rows[i - 1], b = rows[i + 1]
                const newDay = !a || day(a.created_at) !== day(m.created_at)
                const near = (x?: ChatMsg) => !!x && x.user_id === m.user_id && x.kind !== 'sys' && Math.abs(+new Date(x.created_at) - +new Date(m.created_at)) < 180_000
                const faces = seen.get(m.id)
                return (
                  <div key={m.nonce ?? m.id} data-mid={m.id}>
                    {newDay && <div className="text-center text-xs font-bold text-muted py-2">{dayText(m.created_at)}</div>}
                    {firstUnread.current === m.id && <div data-new className="flex items-center gap-2 py-2 text-xs font-black text-gold"><span className="flex-1 h-px bg-gold/40" />Neu<span className="flex-1 h-px bg-gold/40" /></div>}
                    {m.kind === 'sys'
                      ? <div className="text-center text-xs text-muted py-1.5" data-testid="chat-sys">{sysText(m, me)}</div>
                      : <Bubble m={m} me={me} first={newDay || !near(a) || firstUnread.current === m.id} last={!near(b) || day(b!.created_at) !== day(m.created_at)} names={allNames} onMenu={setMenu} onReply={answer} onReact={react} onJump={jump} onPhoto={setBig} onRetry={again} />}
                    {faces && (
                      <div className="flex justify-end gap-0.5 pt-0.5 pr-1" data-testid="chat-seen" aria-label={`Gelesen von ${listText(faces.map((f) => f.name))}`}>
                        {faces.slice(0, 8).map((f) => <motion.span key={f.id} layoutId={`seen-${f.id}`} className="block"><Face id={f.id} name={f.name} className="w-4 h-4 text-[8px]" /></motion.span>)}
                      </div>
                    )}
                  </div>
                )
              })}
              {data && !rows.some((m) => m.kind !== 'sys') && (
                <div className="flex flex-wrap justify-center gap-2 pt-5 pb-3" data-testid="chat-hello">
                  {HELLO.map((t) => <motion.button key={t} type="button" whileTap={{ scale: 0.93 }} onClick={() => send(t)} className="h-12 px-4 rounded-full bg-white/10 font-bold">{t}</motion.button>)}
                </div>
              )}
            </div>
          </div>
          {older && <div className="absolute top-2 inset-x-0 grid place-items-center pointer-events-none"><Spinner /></div>}
          <AnimatePresence>
            {far && (
              <motion.button type="button" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} onClick={() => down(true)} aria-label="Nach unten" data-testid="chat-down" className="absolute right-3 bottom-3 min-w-12 h-12 px-3 rounded-full bg-hertha shadow-xl border border-white/25 font-black">
                {fresh > 0 ? `${fresh} neu ↓` : '↓'}
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        <Composer chat={chat.id} members={chat.members.filter((m) => m.id !== me)} reply={reply} me={me} onCancelReply={() => setReply(null)} onSend={send} onType={iType} onGame={pickGame}
          onPhoto={(p, t) => { say(sendPhoto(chat.id, p, t, reply ?? undefined)); setReply(null) }} />
      </div>

      <MsgMenu m={menu} me={me} members={chat.members} onClose={() => setMenu(null)} onReact={react} onReply={(m) => { setMenu(null); answer(m) }} />
      <InfoSheet open={info} chat={chat} me={me} onClose={closeInfo} />
      <AnimatePresence>
        {big && <motion.button type="button" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setBig(null)} aria-label="Foto schließen" data-testid="chat-photo-big" className="fixed inset-0 z-[57] bg-black grid place-items-center">
          <motion.img src={big} alt="" initial={{ scale: 0.85 }} animate={{ scale: 1 }} className="max-w-full max-h-dvh object-contain" /><span className="absolute right-3 w-12 h-12 rounded-full bg-black/60 grid place-items-center text-xl font-black" style={{ top: 'calc(var(--safe-top) + 12px)' }}>✕</span>
        </motion.button>}
      </AnimatePresence>

      <Sheet open={game === 'pick'} onClose={closeGame} title="Was wollt ihr zocken?"><div className="pb-3"><GameTiles disabled={off} friend onPick={(k) => setGame(k)} prefix="chat" /></div></Sheet>
      <NewKniffelSheet kind={game && game !== 'pick' && isKniffelKind(game) ? game : null} chat={{ n: names.length + 1, done: posted('game') }} onClose={closeGame} />
      <NewMatchSheet game={game && game !== 'pick' && !isKniffelKind(game) && game !== 'poker' ? game : null} chat={{ n: names.length + 1, done: posted('match') }} onClose={closeGame} />
      <PokerSetup who={game === 'poker' ? 'code' : null} chat={{ n: names.length + 1, done: posted('match') }} onClose={closeGame} />
    </div>
  )
}

interface BubbleProps { m: ChatMsg; me: string; first: boolean; last: boolean; names: string[]; onMenu: (m: ChatMsg) => void; onReply: (m: ChatMsg) => void; onReact: (m: ChatMsg, e: string) => void; onJump: (id: number) => void; onPhoto: (img: string) => void; onRetry: (m: ChatMsg) => void }
const Bubble = memo(function Bubble({ m, me, first, last, names, onMenu, onReply, onReact, onJump, onPhoto, onRetry }: BubbleProps) {
  const mine = m.user_id === me, press = useLongPress(), re = m.data.re, forMe = m.mentions.includes(me)
  const card = !m.gone && (m.kind === 'game' || m.kind === 'result'), emoji = !m.gone && m.kind === 'text' && !re && isBigEmoji(m.body ?? '')
  const live = !m.gone && !m.state
  const body = m.gone ? <span className="italic text-muted">Nachricht gelöscht</span>
    : m.kind === 'game' ? <GameCard m={m} me={me} /> : m.kind === 'result' ? <ResultCard m={m} me={me} />
    : <>
      {re && (
        <button type="button" onClick={() => m.reply_to && onJump(m.reply_to)} className={`w-full min-w-32 mb-1.5 rounded-xl px-2.5 py-1.5 text-left border-l-4 ${mine ? 'bg-black/20 border-white/70' : 'bg-white/8 border-cyan'}`}>
          <span className="block text-xs font-black">{re.user === me ? 'Du' : re.name}</span><span className="block text-sm truncate opacity-85">{preview({ kind: re.kind, body: re.text ?? null, data: {}, gone: !!re.gone })}</span>
        </button>
      )}
      {m.kind === 'photo' && <div className={m.body ? 'mb-1.5' : ''}><Photo m={m} onOpen={onPhoto} /></div>}
      {m.body && <span className={emoji ? 'text-5xl leading-tight' : 'whitespace-pre-wrap break-words'} style={{ overflowWrap: 'anywhere' }}>
        {emoji ? m.body : splitText(m.body, names).map((p, i) => p.t === 'text' ? p.v : p.t === 'at' ? <b key={i} className={mine ? 'text-gold' : 'text-cyan'}>{p.v}</b>
          : <a key={i} href={p.v} target={p.v.startsWith(location.origin + location.pathname) ? undefined : '_blank'} rel="noreferrer" className="underline font-semibold">{p.v}</a>)}
      </span>}
    </>
  return (
    <div className={`flex items-end gap-2 ${first ? 'mt-3' : card ? 'mt-2' : 'mt-0.5'} ${mine ? 'justify-end' : ''}`} data-testid="chat-msg" data-mine={mine ? 1 : 0}>
      {!mine && <span className="w-8 shrink-0">{last && <Face id={m.user_id} name={m.name} />}</span>}
      <div className={`min-w-0 max-w-[80%] flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
        {first && !mine && <span className="text-xs font-bold text-muted px-2 pb-0.5">{m.name}</span>}
        {/* Nach rechts wischen = antworten, lange drücken = Menü */}
        <motion.div drag={live ? 'x' : false} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0, right: 0.45 }} dragMomentum={false} onDragEnd={(_, i) => { if (i.offset.x > 70) onReply(m) }} className="max-w-full select-none">
          <div {...(live ? press(() => { fx.hold(); onMenu(m) }) : {})} data-testid="chat-bubble"
            className={`relative w-fit max-w-full ${mine ? 'ml-auto' : ''} ${card || emoji ? '' : `px-3 py-2 rounded-2xl leading-snug ${m.kind === 'photo' ? '!p-1.5' : ''} ${mine ? `bg-hertha ${last ? 'rounded-br-md' : ''}` : `bg-[#12325f] ${last ? 'rounded-bl-md' : ''}`} ${forMe ? 'ring-2 ring-gold' : ''}`} ${m.state ? 'opacity-70' : ''}`}>
            {body}
          </div>
        </motion.div>
        {Object.keys(m.reactions).length > 0 && (
          <div className="flex flex-wrap gap-1 -mt-1 px-1 relative z-10">
            {Object.entries(m.reactions).map(([e, us]) => (
              <motion.button key={e} type="button" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', damping: 12 }} onClick={() => onReact(m, e)} data-testid="chat-reaction"
                className={`h-8 min-w-10 px-2 rounded-full text-sm font-bold border ${us.includes(me) ? 'bg-hertha border-cyan' : 'bg-[#0a2449] border-white/20'}`}>{e}{us.length > 1 && ` ${us.length}`}</motion.button>
            ))}
          </div>
        )}
        {m.state === 'fail' ? <span className="flex text-sm font-bold"><button type="button" onClick={() => onRetry(m)} data-testid="chat-retry" className="h-12 px-2 text-loss">Nicht gesendet, nochmal ↻</button><button type="button" onClick={() => dropFailed(m)} className="h-12 px-2 text-muted">Weg damit</button></span>
          : last && <span className="text-[11px] text-muted px-2 pt-0.5">{m.state === 'send' ? 'wird gesendet …' : clock(m.created_at)}</span>}
      </div>
    </div>
  )
})

function Composer({ chat, members, reply, me, onCancelReply, onSend, onType, onGame, onPhoto }: { chat: string; members: ChatMember[]; reply: ChatMsg | null; me: string; onCancelReply: () => void; onSend: (t: string) => void; onType: () => void; onGame: () => void; onPhoto: (p: ReturnType<typeof packPhoto>, text: string) => void }) {
  const toast = useToast()
  const [text, setText] = useState(() => drafts.get(chat) ?? '')
  const [tray, setTray] = useState(false)
  const [at, setAt] = useState<string | null>(null)
  const [pic, setPic] = useState<{ p: ReturnType<typeof packPhoto>; text: string } | null>(null)
  const area = useRef<HTMLTextAreaElement>(null), cam = useRef<HTMLInputElement>(null), lib = useRef<HTMLInputElement>(null)
  useEffect(() => { if (text) drafts.set(chat, text); else drafts.delete(chat) }, [chat, text])
  useLayoutEffect(() => { const a = area.current!; a.style.height = '48px'; a.style.height = `${Math.min(132, Math.max(48, a.scrollHeight))}px` }, [text])
  useEffect(() => { if (reply) area.current?.focus() }, [reply])
  const look = () => { const a = area.current; setAt(a ? atQuery(a.value, a.selectionStart) : null) }
  const go = () => { const t = text.trim(); if (!t) return; onSend(t); setText(''); setAt(null); area.current?.focus() }
  const hits = at === null ? [] : [...members.map((m) => m.name), ...(members.length > 1 ? ['alle'] : [])].filter((n) => n.toLowerCase().startsWith(at))
  const take = (n: string) => {
    const a = area.current!, c = a.selectionStart, head = text.slice(0, c).replace(/@[^@]*$/, `@${n} `)
    setText(head + text.slice(c)); setAt(null)
    requestAnimationFrame(() => { a.focus(); a.setSelectionRange(head.length, head.length) })
  }
  const chosen = async (f?: File) => { if (!f) return; setTray(false); try { setPic({ p: packPhoto(await openPhoto(f, 1600)), text: '' }) } catch { toast('Das Bild lässt sich nicht öffnen, nimm ein anderes', 'error') } }
  const tile = 'flex-1 h-16 rounded-2xl bg-white/10 font-bold text-sm flex flex-col items-center justify-center'
  return (
    <div className="shrink-0 bg-night/85 border-t border-white/10 px-3 pt-2 pb-safe">
      {hits.length > 0 && <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-3 px-3 pb-2" data-testid="chat-at">{hits.map((n) => <button key={n} type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => take(n)} className="shrink-0 h-12 px-4 rounded-full bg-cyan/20 border border-cyan/50 font-bold">@{n}</button>)}</div>}
      {reply && (
        <div className="flex items-center gap-2 pb-2" data-testid="chat-replying">
          <div className="flex-1 min-w-0 border-l-4 border-cyan rounded-lg bg-white/8 px-3 py-1.5"><div className="text-xs font-black text-cyan">Antwort an {reply.user_id === me ? 'dich' : reply.name}</div><div className="text-sm truncate">{preview(reply)}</div></div>
          <button type="button" onClick={onCancelReply} aria-label="Antwort abbrechen" className="w-12 h-12 rounded-full bg-white/10 font-black">✕</button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <button type="button" onClick={() => { setTray(!tray); if (!tray) area.current?.blur() }} aria-label={tray ? 'Schließen' : 'Foto, Spiel, Sprüche'} aria-expanded={tray} data-testid="chat-plus" className="w-12 h-12 shrink-0 rounded-full bg-white/10 text-3xl font-bold leading-none"><span className={`block transition-transform ${tray ? 'rotate-45' : ''}`}>+</span></button>
        <textarea ref={area} value={text} rows={1} maxLength={1000} placeholder="Nachricht …" data-testid="chat-input" enterKeyHint="enter"
          onChange={(e) => { setText(e.target.value); if (e.target.value) onType(); look() }} onSelect={look} onFocus={() => setTray(false)} onBlur={() => setAt(null)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); go() } }}
          className="flex-1 min-w-0 resize-none rounded-3xl bg-white/10 px-4 py-3 text-base leading-6 font-medium outline-none focus:ring-2 ring-cyan no-scrollbar" style={{ height: 48 }} />
        <button type="button" disabled={!text.trim()} onPointerDown={(e) => e.preventDefault()} onClick={go} aria-label="Senden" data-testid="chat-send" className="w-12 h-12 shrink-0 rounded-full btn-primary disabled:opacity-35 grid place-items-center">
          <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor" aria-hidden><path d="M3 20.5 22 12 3 3.5 3 10l12 2-12 2z" /></svg>
        </button>
      </div>
      {tray && (
        <div className="pt-3" data-testid="chat-tray">
          <div className="flex gap-2">
            <button type="button" onClick={() => cam.current?.click()} className={tile}><span className="text-2xl">📷</span>Kamera</button>
            <button type="button" onClick={() => lib.current?.click()} className={tile}><span className="text-2xl">🖼️</span>Galerie</button>
            <button type="button" onClick={() => { setTray(false); onGame() }} data-testid="chat-game-new" className={tile}><span className="text-2xl">🎲</span>Spiel</button>
          </div>
          <PhraseRow onSend={(t) => { onSend(t); setTray(false) }} />
          <div className="flex justify-between pt-2">{EMOJIS.map((e) => <button key={e} type="button" onClick={() => { onSend(e); setTray(false) }} className="w-11 h-12 text-3xl">{e}</button>)}</div>
        </div>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; chosen(f) }} />
      <input ref={lib} type="file" accept="image/*" hidden data-testid="chat-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; chosen(f) }} />
      <Sheet open={!!pic} onClose={() => setPic(null)} title="Foto schicken">
        {pic && <div className="flex flex-col gap-3 pb-2">
          <img src={pic.p.img} alt="" className="max-h-[46dvh] max-w-full mx-auto rounded-2xl object-contain" />
          <input value={pic.text} maxLength={500} onChange={(e) => setPic({ ...pic, text: e.target.value })} placeholder="Was dazu schreiben …" data-testid="chat-photo-text" className="h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
          <button type="button" onClick={() => { onPhoto(pic.p, pic.text.trim()); setPic(null) }} data-testid="chat-photo-send" className="h-14 rounded-2xl btn-primary font-black text-lg">Schicken</button>
        </div>}
      </Sheet>
    </div>
  )
}

/** Lange gedrückt: reagieren, antworten, kopieren, löschen */
function MsgMenu({ m: now, me, members, onClose, onReact, onReply }: { m: ChatMsg | null; me: string; members: ChatMember[]; onClose: () => void; onReact: (m: ChatMsg, e: string) => void; onReply: (m: ChatMsg) => void }) {
  const toast = useToast()
  const [sure, setSure] = useState(false)
  // Inhalt bleibt stehen, während das Fenster zugeht
  const kept = useRef<ChatMsg | null>(null)
  if (now) kept.current = now
  const m = now ?? kept.current
  useEffect(() => setSure(false), [now])
  const row = 'min-h-14 rounded-2xl bg-white/8 px-4 font-bold text-left flex items-center gap-3'
  const copy = async () => { try { await navigator.clipboard.writeText(m!.body!); toast('Kopiert', 'good') } catch { toast('Kopieren geht hier nicht', 'error') } onClose() }
  const del = async () => { if (!sure) { setSure(true); return } onClose(); const { error } = await supabase.rpc('chat_delete', { p_id: m!.id }); if (error) toast(errText(error), 'error') }
  const who = m ? Object.entries(m.reactions) : []
  return (
    <Sheet open={!!now} onClose={onClose} title={m ? (m.user_id === me ? 'Deine Nachricht' : m.name) : ''}>
      {m && <div className="flex flex-col gap-2 pb-3" data-testid="chat-menu">
        <div className="text-sm text-muted line-clamp-2 px-1">{preview(m)}</div>
        <div className="flex justify-between py-1">{QUICK.map((e) => <motion.button key={e} type="button" whileTap={{ scale: 0.8 }} onClick={() => onReact(m, e)} data-testid={`react-${e}`} className={`w-13 h-13 min-w-12 min-h-12 rounded-full text-3xl ${m.reactions[e]?.includes(me) ? 'bg-hertha ring-2 ring-cyan' : 'bg-white/10'}`}>{e}</motion.button>)}</div>
        {who.length > 0 && <div className="rounded-2xl bg-white/5 px-4 py-3 text-sm flex flex-col gap-1">{who.map(([e, us]) => <div key={e}>{e} {listText(us.map((u) => (u === me ? 'Du' : members.find((x) => x.id === u)?.name ?? 'Jemand')))}</div>)}</div>}
        <button type="button" onClick={() => onReply(m)} data-testid="chat-reply" className={row}><span aria-hidden>↩️</span>Antworten</button>
        {m.body && <button type="button" onClick={copy} className={row}><span aria-hidden>📋</span>Kopieren</button>}
        {m.user_id === me && <button type="button" onClick={del} data-testid="chat-delete" className={`${row} ${sure ? '!bg-loss' : 'text-loss'}`}><span aria-hidden>🗑️</span>{sure ? 'Wirklich für alle löschen?' : 'Für alle löschen'}</button>}
      </div>}
    </Sheet>
  )
}

/** Wer ist drin, dazuholen, umbenennen, gehen. Rauswerfen und beenden kann nur der Ersteller */
function InfoSheet({ open, chat, me, onClose }: { open: boolean; chat: Chat; me: string; onClose: () => void }) {
  const toast = useToast()
  const boss = chat.owner === me
  const friends = useFriends(me)
  const [add, setAdd] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [name, setName] = useState(chat.name ?? '')
  const [sure, setSure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setAdd(false); setPicked([]); setName(chat.name ?? ''); setSure(null) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const call = async (fn: string, args: Record<string, unknown>) => {
    if (busy) return false
    setBusy(true)
    const { error } = await supabase.rpc(fn, { p_chat: chat.id, ...args })
    setBusy(false); setSure(null)
    if (error) toast(errText(error), 'error')
    return !error
  }
  const free: Friend[] = (friends.rows ?? []).filter((f) => f.status === 'friend' && !chat.members.some((m) => m.id === f.id) && (boss || !chat.kicked.includes(f.id)))
  const people = [...chat.members].sort((a, b) => Number(b.online) - Number(a.online))
  return (
    <Sheet open={open} onClose={onClose} title={add ? 'Kumpels dazuholen' : chatTitle(chat, me)}>
      {add ? (
        <div className="flex flex-col gap-3" data-testid="chat-add">
          <p className="text-sm text-muted">Sie sehen alles, was bisher geschrieben wurde.</p>
          <MatePicker friends={free} picked={picked} onToggle={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} />
          <div className="sticky bottom-0 -mx-4 px-4 pt-2 pb-2 bg-[#04193a] flex gap-2">
            <button type="button" onClick={() => setAdd(false)} className="h-14 px-5 rounded-2xl bg-white/10 font-bold">Zurück</button>
            <button type="button" disabled={busy || !picked.length} onClick={async () => { if (await call('chat_add', { p_users: picked })) onClose() }} data-testid="chat-add-go" className="flex-1 h-14 rounded-2xl btn-primary font-black text-lg disabled:opacity-40">Dazuholen</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 pb-3" data-testid="chat-settings">
          <form onSubmit={async (e) => { e.preventDefault(); if (await call('chat_rename', { p_name: name })) onClose() }} className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="Name für die Runde" aria-label="Name für die Runde" data-testid="chat-rename" className="flex-1 min-w-0 h-12 rounded-xl bg-white/10 px-3 font-semibold outline-none focus:ring-2 ring-cyan" />
            {name.trim() !== (chat.name ?? '') && <button disabled={busy} data-testid="chat-rename-go" className="h-12 px-4 rounded-xl btn-primary font-black">Speichern</button>}
          </form>
          <div className="flex flex-col gap-1.5">
            {people.map((m) => (
              <div key={m.id} className="min-h-14 flex items-center gap-3 rounded-2xl bg-white/5 pl-3 pr-1" data-testid={`chat-member-${m.name}`}>
                <span className="relative"><Face id={m.id} name={m.name} className="w-10 h-10" /><OnlineDot on={m.online} className="absolute right-0 bottom-0" /></span>
                <span className="flex-1 min-w-0"><span className="block font-bold truncate">{m.id === me ? 'Du' : m.name}</span><span className={`block text-xs ${m.online ? 'text-win font-bold' : 'text-muted'}`}>{m.online ? 'online' : 'gerade nicht da'}{m.id === chat.owner ? ' · hat den Chat gestartet' : ''}</span></span>
                {boss && m.id !== me && (sure === m.id
                  ? <button type="button" disabled={busy} onClick={() => call('chat_kick', { p_user: m.id })} data-testid="chat-kick-sure" className="h-12 px-4 rounded-xl bg-loss font-black">Rauswerfen?</button>
                  : <button type="button" onClick={() => setSure(m.id)} aria-label={`${m.name} rauswerfen`} data-testid={`chat-kick-${m.name}`} className="w-12 h-12 font-black text-muted">✕</button>)}
              </div>
            ))}
          </div>
          {free.length > 0 && <button type="button" onClick={() => setAdd(true)} data-testid="chat-add-open" className="h-14 rounded-2xl btn-white font-black text-lg">+ Kumpels dazuholen</button>}
          <p className="text-sm text-muted leading-snug">Der Chat bleibt, solange jemand von euch online ist, und noch eine Stunde danach. Dann ist alles weg, auch die Fotos. Aufs Handy kommt nur etwas, wenn dich jemand mit @{chat.members.find((m) => m.id === me)?.name ?? 'Name'} oder @alle anspricht.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => (sure === 'leave' ? call('chat_leave', {}) : setSure('leave'))} data-testid="chat-leave" className={`flex-1 min-h-12 rounded-2xl border border-loss/50 font-bold ${sure === 'leave' ? 'bg-loss' : 'text-loss'}`}>{sure === 'leave' ? 'Wirklich gehen?' : 'Chat verlassen'}</button>
            {boss && <button type="button" disabled={busy} onClick={() => (sure === 'end' ? call('chat_end', {}) : setSure('end'))} data-testid="chat-end" className={`flex-1 min-h-12 rounded-2xl border border-loss/50 font-bold ${sure === 'end' ? 'bg-loss' : 'text-loss'}`}>{sure === 'end' ? 'Für alle löschen?' : 'Für alle beenden'}</button>}
          </div>
        </div>
      )}
    </Sheet>
  )
}
